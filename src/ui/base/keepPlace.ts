// The bar and the label about the connection stand between a page's list and its
// buttons. When one goes while the list is at its end, the browser would pull the rows
// down into the room it leaves: a spare space under the list keeps them where they are,
// until it is out of sight.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * `rows` names the rows on the page: when they change, they move anyway. `status` is what
 * the label about the connection, which stands below the list like the bar, goes by.
 */
export function useKeepPlace(
  bar: object | null,
  rows: string,
  status: string,
): RefObject<HTMLDivElement | null> {
  const spare = useRef<HTMLDivElement>(null);
  // Where the list was last scrolled to.
  const top = useRef(0);
  const last = useRef(rows);
  useEffect(() => {
    const el = spare.current!;
    const main = el.closest('main');
    if (!main) return;
    const scrolled = () => {
      const below = main.scrollHeight - main.clientHeight - main.scrollTop;
      if (el.offsetHeight) el.style.height = `${Math.max(0, el.offsetHeight - below)}px`;
      top.current = main.scrollTop;
    };
    main.addEventListener('scroll', scrolled);
    return () => main.removeEventListener('scroll', scrolled);
  }, []);
  useLayoutEffect(() => {
    const same = last.current === rows;
    last.current = rows;
    const el = spare.current!;
    const main = el.closest('main');
    // Reading the position makes the browser lay out, and so pull the rows down.
    if (!same || !main || main.scrollTop >= top.current) return;
    el.style.height = `${el.offsetHeight + top.current - main.scrollTop}px`;
    main.scrollTop = top.current;
  }, [bar, rows, status]);
  return spare;
}
