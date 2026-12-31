import { useState } from 'react';
import { usePort } from '../port.ts';
import { saveFile } from './saveFile.ts';

/** "Save a copy": of the household's data or of one's own, and whether the last try left no file. */
export function useCopy(kind: 'all' | 'own' = 'all') {
  const port = usePort();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const copy = async () => {
    setState('busy');
    const saved = await (kind === 'all' ? port.exportAll() : port.exportOwn())
      .then(saveFile)
      .catch(() => false);
    setState(saved ? 'idle' : 'failed');
  };
  return { copy: () => void copy(), busy: state === 'busy', failed: state === 'failed' };
}
