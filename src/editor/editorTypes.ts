import { CelebrityTemplate } from '../types/card';

export interface EditorCardEntry {
  localKey: string;
  originalId: string | null;
  template: CelebrityTemplate;
  stagedPortraitDataUrl: string | null;
  markDeleteDiskPortrait: boolean;
}
