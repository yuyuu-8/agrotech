import { lazy, Suspense } from 'react';
import type { Place } from './api';
import { MapBoundary } from './MapBoundary';
import { placeName } from './texts';
import { input, note } from './ui';

const FieldMap = lazy(() => import('./FieldMap'));

const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  111 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180));

/** Общий сайт: расчёты готовы заранее, поэтому поле выбирают из подготовленных. */
export function PointPicker({ points, field, onPick }: { points: Place[]; field: Place; onPick: (field: Place) => void }) {
  const nearest = (lat: number, lon: number) => points.reduce((best, p) => (km(p, { lat, lon }) < km(best, { lat, lon }) ? p : best));
  return (
    <div className="space-y-3 max-w-2xl">
      <label className={`${note} block max-w-xs`}>
        Поле
        <select className={input} value={field.id} onChange={(e) => onPick(points.find((p) => p.id === e.target.value)!)}>
          {points.map((p) => <option key={p.id} value={p.id}>{placeName(p)}</option>)}
        </select>
      </label>
      <MapBoundary>
        <Suspense fallback={<div className="h-80" />}>
          <FieldMap place={field} points={points} onPick={(lat, lon) => onPick(nearest(lat, lon))} />
        </Suspense>
      </MapBoundary>
      <p className={note}>
        Готовых полей на карте: {points.length}. Щелчок выбирает ближайшее. Погода и почва у каждого поля свои, поэтому для другого места ответ приблизительный.
      </p>
    </div>
  );
}
