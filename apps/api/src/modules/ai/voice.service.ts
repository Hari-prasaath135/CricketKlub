import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SpeakResponse, TranscribeResponse } from '@crcibuzz/contracts';
import { getEnv } from '../config/env.js';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB

@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async transcribeAudio(params: {
    audioBase64: string;
    mimeType: string;
  }): Promise<TranscribeResponse> {
    const env = getEnv();
    if (env.AI_PROVIDER !== 'groq' || env.AI_API_KEY.trim().length === 0) {
      throw new ServiceUnavailableException(
        'Voice transcription requires Groq API configuration',
      );
    }

    const audioBuffer = Buffer.from(params.audioBase64, 'base64');
    if (audioBuffer.length === 0 || audioBuffer.length > MAX_AUDIO_BYTES) {
      throw new BadRequestException('Audio clip must be between 1 byte and 2 MB');
    }

    const ext = params.mimeType.includes('wav')
      ? 'wav'
      : params.mimeType.includes('mp4') || params.mimeType.includes('m4a')
        ? 'm4a'
        : params.mimeType.includes('ogg')
          ? 'ogg'
          : 'webm';

    const form = new FormData();
    form.append(
      'file',
      new Blob([audioBuffer], { type: params.mimeType }),
      `question.${ext}`,
    );
    form.append('model', env.GROQ_STT_MODEL);
    form.append('response_format', 'json');

    try {
      const res = await this.fetchWithTimeout(
        'https://api.groq.com/openai/v1/audio/transcriptions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.AI_API_KEY}`,
          },
          body: form,
        },
        env.AI_TIMEOUT_MS,
      );

      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`Groq STT HTTP ${res.status}${body ? `: ${body}` : ''}`);
      }
      const data = (await res.json()) as { text?: string };
      const transcript = data.text?.trim() ?? '';
      if (!transcript) {
        throw new Error('Empty transcription returned');
      }
      return { transcript };
    } catch (err) {
      this.logger.warn(`Groq STT failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'Voice transcription temporarily unavailable; please type your question',
      );
    }
  }

  async synthesizeSpeech(params: {
    text: string;
    language?: string;
  }): Promise<SpeakResponse> {
    const env = getEnv();
    if (env.SARVAM_API_KEY.trim().length === 0) {
      throw new ServiceUnavailableException(
        'Voice playback requires SARVAM_API_KEY configuration',
      );
    }

    try {
      const res = await this.fetchWithTimeout(
        'https://api.sarvam.ai/text-to-speech',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': env.SARVAM_API_KEY,
          },
          body: JSON.stringify({
            inputs: [params.text.slice(0, 500)],
            target_language_code: params.language ?? env.SARVAM_TTS_LANGUAGE,
            speaker: env.SARVAM_TTS_SPEAKER,
            model: env.SARVAM_TTS_MODEL,
          }),
        },
        env.AI_TIMEOUT_MS,
      );

      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`Sarvam TTS HTTP ${res.status}${body ? `: ${body}` : ''}`);
      }
      const data = (await res.json()) as { audios?: string[] };
      const audioBase64 = data.audios?.[0];
      if (!audioBase64) {
        throw new Error('Empty Sarvam audio response');
      }
      return {
        audioBase64,
        mimeType: 'audio/wav',
      };
    } catch (err) {
      this.logger.warn(`Sarvam TTS failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'Voice synthesis temporarily unavailable; showing text answer',
      );
    }
  }
}
