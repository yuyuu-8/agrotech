import { Map, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';

setWorkerUrl(workerUrl);

const BELARUS: [[number, number], [number, number]] = [[22.9, 51.1], [33.0, 56.3]];

interface Props {
  place: { lat: number; lon: number } | null;
  onPick: (lat: number, lon: number) => void;
}

/** Карта Беларуси: щелчок выбирает точку. Те же координаты можно ввести в полях под картой. */
export default function FieldMap({ place, onPick }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const marker = useRef<Marker>(null);
  const pick = useRef(onPick);
  const [lat, lon] = [place?.lat, place?.lon];
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  useEffect(() => {
    const map = new Map({
      container: container.current!,
      style: 'https://tiles.openfreemap.org/styles/positron',
      bounds: BELARUS,
      fitBoundsOptions: { padding: 8 },
      dragRotate: false,
      cooperativeGestures: true, // страница прокручивается, не меняя масштаб карты
      locale: {
        'Map.Title': 'Карта',
        'Marker.Title': 'Выбранное поле',
        'NavigationControl.ZoomIn': 'Приблизить',
        'NavigationControl.ZoomOut': 'Отдалить',
        'AttributionControl.ToggleAttribution': 'Источники карты',
        'CooperativeGesturesHandler.WindowsHelpText': 'Чтобы изменить масштаб, прокручивайте с клавишей Ctrl',
        'CooperativeGesturesHandler.MacHelpText': 'Чтобы изменить масштаб, прокручивайте с клавишей ⌘',
        'CooperativeGesturesHandler.MobileHelpText': 'Двигайте карту двумя пальцами',
      },
    });
    map.addControl(new NavigationControl({ showCompass: false }));
    map.on('load', () => map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    map.on('click', ({ lngLat }) => pick.current(Number(lngLat.lat.toFixed(3)), Number(lngLat.lng.toFixed(3))));
    marker.current = new Marker({ color: '#047857' }).setLngLat([0, 0]).addTo(map);
    // Карта создаётся, когда у блока ещё нет размера, и сама первое его появление пропускает.
    const sized = new ResizeObserver(() => {
      if (!container.current?.clientWidth) return;
      sized.disconnect();
      map.resize().fitBounds(BELARUS, { padding: 8, animate: false });
    });
    sized.observe(container.current!);
    return () => {
      sized.disconnect();
      map.remove();
    };
  }, []);

  useEffect(() => {
    marker.current?.setLngLat([lon ?? 0, lat ?? 0]);
  }, [lat, lon]);

  return <div ref={container} className="h-80 rounded-lg overflow-hidden border border-[var(--border)]" role="application" aria-label="Карта: щёлкните, чтобы выбрать поле" />;
}
