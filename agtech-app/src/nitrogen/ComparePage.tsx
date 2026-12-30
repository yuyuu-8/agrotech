import { useEffect, useRef, useState } from 'react';
import type { Place } from './api';

/** Страница сервиса pareto-field с фронтом Парето для поля, выбранного на вкладке «Доза азота». */
export function ComparePage({ site, field }: { site: string; field: Place }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(700);
  useEffect(() => {
    const resize = ({ source, data }: MessageEvent) => {
      if (source === frame.current?.contentWindow && typeof data?.paretoHeight === 'number') setHeight(data.paretoHeight);
    };
    window.addEventListener('message', resize);
    return () => window.removeEventListener('message', resize);
  }, []);
  return <iframe ref={frame} title="Сравнение вариантов" src={`${site}/?embed&field=${encodeURIComponent(field.id)}`} style={{ height }} className="w-full border-0" />;
}
