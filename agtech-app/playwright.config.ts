import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

// Настоящие процессы с пустыми базами: pareto-field, сервер AgroTech и ещё два его экземпляра с той же базой –
// один обращается к выключенному сервису, другому адрес сервиса не задан.
const PARETO = process.env.PARETO_FIELD_PATH ?? resolve('../../pareto-field');
const backend = resolve('../backend');
const python = join(backend, '.venv/bin/python');
const data = mkdtempSync(join(tmpdir(), 'agrotech-'));
const openmp = join(backend, '.venv/lib/python3.12/site-packages/sklearn/.dylibs'); // macOS без brew install libomp
// Переменная задаётся в самой команде: системная оболочка macOS убирает DYLD_* из окружения.
const run = `${existsSync(openmp) ? `DYLD_LIBRARY_PATH='${openmp}' ` : ''}'${python}' manage.py`;
const django = (port: number, service: string) => ({
  command: `${port === 18022 ? `${run} migrate -v0 && touch '${data}/ready'` : `until [ -f '${data}/ready' ]; do sleep 0.2; done`} && ${run} runserver --noreload ${port}`,
  cwd: backend,
  env: { DATABASE: join(data, 'agrotech.sqlite3'), PARETO_API_URL: service, PARETO_SITE_URL: service },
  url: `http://127.0.0.1:${port}/api/v1/nitrogen/runs/`,
});

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  workers: 1, // история общая
  use: { baseURL: 'http://localhost:14175', channel: 'chrome', locale: 'ru', launchOptions: { args: ['--no-proxy-server'] } },
  webServer: [
    {
      command: `exec '${join(PARETO, 'api/.venv/bin/python')}' -m pareto_field`,
      cwd: join(PARETO, 'api'),
      env: { PORT: '18021', PARETO_DATA: join(data, 'pareto') },
      url: 'http://127.0.0.1:18021/v1/meta',
    },
    django(18022, 'http://127.0.0.1:18021'),
    django(18023, 'http://127.0.0.1:18029'),
    django(18024, ''),
    { command: 'npx vite build --outDir node_modules/.e2e && npx vite preview --outDir node_modules/.e2e --port 14175 --strictPort',
      env: { VITE_API_URL: 'http://127.0.0.1:18022' }, url: 'http://localhost:14175' },
  ],
});
