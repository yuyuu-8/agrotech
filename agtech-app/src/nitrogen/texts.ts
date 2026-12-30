import type { ListedRun, Place, Uptake } from './api';

export const UPTAKE: Record<Uptake, string> = { rnup_low: 'слабое', main: 'среднее', rnup_high: 'сильное' };

const format = (digits: number, sign = false) =>
  new Intl.NumberFormat('ru', { minimumFractionDigits: digits, maximumFractionDigits: digits, ...(sign && { signDisplay: 'exceptZero' as const }) });
const plain = [0, 1].map((d) => format(d));
const signed = [0, 1].map((d) => format(d, true));
export const number = (value: number, digits: 0 | 1 = 0) => plain[digits].format(value);
export const change = (value: number, digits: 0 | 1 = 0) => signed[digits].format(value);
export const percent = (value: number, digits: 0 | 1 = 0) => `${number(value, digits)}\u00a0%`;

const coordinate = (value: number) => value.toLocaleString('ru', { maximumFractionDigits: 3 });
export const placeName = (place: Place) =>
  place.name ? place.name : place.id === 'reference' ? 'опорное поле под Минском' : `поле ${coordinate(place.lat)}; ${coordinate(place.lon)}`;
export const runName = (run: ListedRun) => (run.kind === 'advice' ? 'Совет о дозе' : `Сезон ${run.request.year} года`);
export const day = (iso: string) => new Date(`${iso}T00:00`).toLocaleDateString('ru', { day: 'numeric', month: 'long' });

/** Азота в карбамиде 46 %. */
export const urea = (nitrogen: number) => nitrogen / 0.46;

export const STATUS: Record<string, string> = {
  queued: 'ждёт очереди',
  running: 'считается',
  done: 'готов',
  failed: 'не удался',
  cancelled: 'остановлен',
  interrupted: 'прерван: сервис перезапускался',
  lost: 'потерян: сервис его больше не хранит',
};

export const WARNINGS: Record<string, string> = {
  CALIBRATION_BELARUS_TRIALS: 'Модель настроена по опубликованным опытам в Беларуси. Вымывание сверено только с лизиметрами в Минске, и ответ зависит от того, с какой почвой сравнивать.',
  DROUGHT_LOSS_NOT_VALIDATED: 'Потери урожая от засухи с опытами не сверены.',
  FIELD_NOT_VALIDATED: 'Для этого поля модель не проверена. Срок сева (25 апреля) и азот в дожде взяты для Минского района.',
  ORGANIC_MATTER_ASSUMED: 'Гумус пахотного слоя принят равным 2,2 %, как в среднем по пашне Беларуси.',
  REFERENCE_SOIL_USED: 'Вместо почвы поля взят профиль опорного поля под Минском.',
  ADVICE_DOSE_LIMIT: 'Наибольшая доза в расчёте 120 кг/га. При части вариантов усвоения урожай на ней ещё растёт, поэтому настоящий максимум может быть выше.',
  ADVICE_NO_RESPONSE: 'Урожай на этом поле в модели почти не зависит от азота, поэтому подобрать дозу она не может.',
  SEASON_ERROR_INSIDE_MODEL: 'Итог года посчитан той же моделью. Её собственная ошибка в интервал не входит.',
  SEASON_NOT_STUDIED: 'Точность такого расчёта проверена только для опорного поля и доз 60 и 10 кг/га.',
};
