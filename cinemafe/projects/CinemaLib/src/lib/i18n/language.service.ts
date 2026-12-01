import { Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

export type AppLanguage = 'vi' | 'en';

export interface LanguageOption {
  code: AppLanguage;
  /** Native name, always shown in its own language. */
  label: string;
}

const STORAGE_KEY = 'cinema_lang';
const DEFAULT_LANG: AppLanguage = 'vi';

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'en', label: 'English' },
];

/**
 * Central language state for both apps. Wraps ngx-translate's TranslateService,
 * persists the chosen locale to localStorage (mirroring the existing theme
 * pattern), and keeps a signal so templates react to switches.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly translate = inject(TranslateService);

  readonly current = signal<AppLanguage>(DEFAULT_LANG);
  readonly languages = SUPPORTED_LANGUAGES;

  /**
   * Called once at startup (via provideAppInitializer) to apply the saved locale. The returned promise settles when the
   * dictionary has been loaded, and Angular holds the first render until then: without it the app painted raw keys
   * ("promotionCampaigns.subtitle") for a few hundred ms and the real text replaced them, shifting the layout (CLS 0.4 on
   * the admin campaign page, where the long key wrapped the header's action button onto a second line).
   */
  init(): Promise<unknown> {
    this.translate.addLangs(SUPPORTED_LANGUAGES.map((l) => l.code));
    this.translate.setFallbackLang(DEFAULT_LANG);
    return this.load(this.read());
  }

  use(lang: AppLanguage): void {
    void this.load(lang);
  }

  private load(lang: AppLanguage): Promise<unknown> {
    const next = this.isSupported(lang) ? lang : DEFAULT_LANG;
    // The loader already falls back to the bundled base dictionary on an HTTP error, so this does not reject in practice;
    // the catch keeps a failure from ever blocking the application from starting.
    const loaded = firstValueFrom(this.translate.use(next)).catch(() => undefined);
    this.current.set(next);
    this.persist(next);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    return loaded;
  }

  toggle(): void {
    this.use(this.current() === 'vi' ? 'en' : 'vi');
  }

  private isSupported(lang: string): lang is AppLanguage {
    return SUPPORTED_LANGUAGES.some((l) => l.code === lang);
  }

  private read(): AppLanguage {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved && this.isSupported(saved) ? saved : DEFAULT_LANG;
    } catch {
      return DEFAULT_LANG;
    }
  }

  private persist(lang: AppLanguage): void {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* storage unavailable — keep in-memory state only */
    }
  }
}
