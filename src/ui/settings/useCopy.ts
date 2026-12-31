import { useState } from 'react';
import { usePort } from '../port.ts';
import { saveFile } from './saveFile.ts';

/** "Save a copy": of the household's data or of one's own, and whether the last try left no file. */
export function useCopy(kind: 'all' | 'own' = 'all') {
  const port = usePort();
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'saved'>('idle');
  const copy = async () => {
    setState('busy');
    const saved = await (kind === 'all' ? port.exportAll() : port.exportOwn())
      .then(saveFile)
      .catch(() => false);
    setState(saved ? 'saved' : 'failed');
  };
  return {
    kind,
    copy: () => void copy(),
    busy: state === 'busy',
    failed: state === 'failed',
    saved: state === 'saved',
  };
}
