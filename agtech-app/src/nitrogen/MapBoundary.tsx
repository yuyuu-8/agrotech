import { Component, type ReactNode } from 'react';

/** Без карты (нет сети или WebGL) остаётся ввод координат. */
export class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? <p className="text-sm">Карта не загрузилась. Введите координаты ниже.</p> : this.props.children);
}
