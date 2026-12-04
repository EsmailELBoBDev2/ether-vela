import { hasSubtitleSearch, type SubtitleLanguages, type SubtitleSearchResult } from '../../adapter/media-actions';
import { deviceLanguages, type SubtitleLanguage } from '../../subtitle-languages';
import type { PlaybackState } from '../playback';
import { isOfflinePlayback } from './offline';
import type { Session } from '../session';
import type { PlaybackPlan } from '../../wire';

/** Subtitle provider requests and the viewer's recent search languages. */
export class PlaybackSubtitles {
  constructor(private readonly session: Session, private readonly current: () => PlaybackState) {}

  get available(): boolean {
    if (isOfflinePlayback(this.current().sessionId)) return false;
    try { return hasSubtitleSearch(this.session.selected().adapter); } catch { return false; }
  }

  /** Languages the viewer searched in this run, most recent first: they lead the picker next time. */
  private searchedLanguages: string[] = [];
  /** One session's answer, asked once: the menu asks every time it opens. */
  private languageAnswer?: { sessionId: string; answer: Promise<SubtitleLanguages | null> };

  /** The languages a search takes, the viewer's first (the server's preference, recent searches,
   * the device's languages); null when this server has no subtitle search. */
  async subtitleLanguages(serverPreferred: readonly string[] = []): Promise<{ languages: SubtitleLanguage[]; preferred: string[] } | null> {
    const api = (await this.session.ready()).adapter;
    if (!hasSubtitleSearch(api)) return null;
    const sessionId = this.current().sessionId;
    if (this.languageAnswer?.sessionId !== sessionId) {
      const answer = api.subtitleLanguages(sessionId);
      const entry = { sessionId, answer };
      this.languageAnswer = entry;
      answer.catch(() => { if (this.languageAnswer === entry) this.languageAnswer = undefined; });
    }
    const found = await this.languageAnswer.answer;
    if (!found?.languages.length) return null;
    return { languages: found.languages, preferred: [...serverPreferred, ...found.preferred, ...this.searchedLanguages, ...deviceLanguages()] };
  }

  /** Without a language, the server's (or the device's) most preferred one. */
  async searchSubtitles(language?: string): Promise<SubtitleSearchResult> {
    const api = (await this.session.ready()).adapter;
    if (!hasSubtitleSearch(api)) throw new Error('Subtitle search is unavailable on this server');
    const result = await api.searchSubtitles(this.current().sessionId, language);
    if (language) this.searchedLanguages = [language, ...this.searchedLanguages.filter(code => code !== language)].slice(0, 4);
    return result;
  }

  async download(
    id: string,
    apply: (sessionId: string, previous: PlaybackPlan | null, plan: PlaybackPlan) => Promise<string | null>,
  ): Promise<string | null> {
    const connection = await this.session.ready();
    const api = connection.adapter;
    if (!hasSubtitleSearch(api)) throw new Error('Subtitle search is unavailable on this server');
    const { sessionId, plan: previous } = this.current();
    const plan = connection.plan(await api.downloadSubtitle(sessionId, id, this.session.key()));
    return apply(sessionId, previous, plan);
  }
}
