import axios, { AxiosError } from 'axios';
import { z } from 'zod';

const BASE = `${import.meta.env.VITE_API_URL ?? 'http://localhost:8000'}/api/v1/nitrogen`; // пустая строка: сайт и сервер на одном адресе

const uptake = z.enum(['rnup_low', 'main', 'rnup_high']);
export type Uptake = z.infer<typeof uptake>;

const place = z.object({ id: z.string(), lat: z.number(), lon: z.number(), name: z.string().nullish(), first_year: z.number().optional() });
export type Place = z.infer<typeof place>;
export const REFERENCE: Place = { id: 'reference', lat: 53.9, lon: 27.57 };
const field = place.extend({ status: z.enum(['preparing', 'ready', 'failed']), error: z.string().nullable() });
export type Field = z.infer<typeof field>;

const neighbour = z
  .object({ dose: z.number(), yield_loss_percent: z.number(), d_yield_kg_ha: z.number(), d_leached_kg_n_ha: z.number(), d_cost_byn_ha: z.number() })
  .nullable();
const plan = z.object({
  for_theta: uptake,
  dose: z.number(),
  cost_byn_ha: z.number(),
  outcomes: z.array(z.object({ theta: uptake, yield_loss_percent: z.number(), leached_kg_n_ha: z.number() })),
  less: neighbour,
  more: neighbour,
});
export type Plan = z.infer<typeof plan>;
const advice = z.object({
  choices: z.array(z.object({ yield_loss_percent: z.number(), plans: z.array(plan), any_uptake_dose: z.number(), least_leaching_reached: z.boolean() })),
});
export type AdviceResult = z.infer<typeof advice>;

const interval = z.object({ expected: z.number(), low: z.number(), high: z.number() });
const season = z.object({
  year: z.number(),
  yield_kg_ha: z.number(),
  leached_kg_n_ha: z.number(),
  usual: interval,
  steps: z.array(
    interval.extend({ known_until: z.string(), leached_so_far: z.number(), coverage: z.number().nullable(), rain_mm: z.number(), usual_rain_mm: z.number() }),
  ),
});
export type SeasonResult = z.infer<typeof season>;

const listed = z.object({
  id: z.string(),
  kind: z.enum(['advice', 'season']),
  place,
  request: z.object({ year: z.number().optional(), x1: z.number().optional(), x2: z.number().optional(), theta: uptake.optional() }),
  status: z.string(),
  created_at: z.string(),
});
export type ListedRun = z.infer<typeof listed>;
const run = listed.extend({
  progress: z.object({ evaluated: z.number(), total: z.number() }).nullable(),
  result: z.unknown(),
  warnings: z.array(z.string()),
  error: z.string(),
});
export type Run = z.infer<typeof run>;

const status = z.discriminatedUnion('state', [
  z.object({ state: z.literal('disabled') }),
  z.object({ state: z.literal('unavailable') }),
  z.object({ state: z.literal('ready'), limits: z.object({ first_year: z.number(), last_year: z.number(), points: z.array(place).nullish() }), site: z.string() }),
]);

const refusal = z.object({ detail: z.object({ code: z.string(), message: z.string() }) });

export class NitrogenError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function call<T>(schema: z.ZodType<T>, method: 'GET' | 'POST' | 'DELETE', path: string, data?: unknown): Promise<T> {
  try {
    return schema.parse((await axios.request({ url: BASE + path, method, data, timeout: 15_000 })).data);
  } catch (error) {
    const answer = refusal.safeParse(error instanceof AxiosError ? error.response?.data : undefined);
    if (answer.success) throw new NitrogenError(answer.data.detail.code, answer.data.detail.message);
    throw new NitrogenError('UNAVAILABLE', 'Сервер AgroTech не отвечает.');
  }
}

export const SPRING_BARLEY = 'spring_barley';

export const api = {
  status: () => call(status, 'GET', '/status/'),
  createField: (body: { lat: number; lon: number; soil: 'field' | 'reference'; mineral_soil: boolean }) => call(field, 'POST', '/fields/', body),
  field: (id: string) => call(field, 'GET', `/fields/${id}/`),
  advice: (field_id: string) => call(run, 'POST', '/advice/', { crop: SPRING_BARLEY, field_id }),
  season: (field_id: string, year: number, plan: { x1?: number; x2?: number; theta?: Uptake } = {}) =>
    call(run, 'POST', '/seasons/', { crop: SPRING_BARLEY, field_id, year, x1: plan.x1, x2: plan.x2, theta: plan.theta }),
  run: (id: string) => call(run, 'GET', `/runs/${id}/`),
  stop: (id: string) => call(run, 'DELETE', `/runs/${id}/`),
  history: () => call(z.array(listed), 'GET', '/runs/'),
};

export const asAdvice = (value: unknown): AdviceResult => advice.parse(value);
export const asSeason = (value: unknown): SeasonResult => season.parse(value);
