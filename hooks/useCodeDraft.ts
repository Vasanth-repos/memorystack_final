import { useEffect, useRef, useState } from 'react';
import type { SupportedLanguage } from '../types/problem';
import { loadDraft, saveDraft } from '../services/draftService';
import { useStore } from '../store/useStore';

export function useCodeDraft(id: string, language: SupportedLanguage, starter = '') {
  const userId = useStore(s => s.user?.id || 'anonymous');
  const [source, setSource] = useState(starter);
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setLoaded(false);
    loadDraft(id, language, userId).then(v => {
      if (live) {
        setSource(v ?? starter);
        setLoaded(true);
      }
    });
    return () => {
      live = false;
    };
  }, [id, language, starter, userId]);

  useEffect(() => {
    if (!loaded) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveDraft(id, language, source, userId), 400);
    return () => clearTimeout(timer.current);
  }, [id, language, source, loaded, userId]);

  return { source, setSource, loaded };
}
