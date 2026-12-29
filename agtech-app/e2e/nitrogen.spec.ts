import { expect, type Page, test } from '@playwright/test';

const ru = (value: number, digits = 0) => value.toLocaleString('ru', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const section = (page: Page, name: string) => page.getByRole('region', { name });
const advice = (page: Page) => section(page, 'Сколько внести');
const season = (page: Page) => section(page, 'Прошлый сезон по шагам');

async function openNitrogen(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Доза азота', exact: true }).click();
}

/** Тот же сайт с другим экземпляром сервера AgroTech. */
const useServer = (page: Page, port: number) =>
  page.route('http://127.0.0.1:18022/**', (route) => route.continue({ url: route.request().url().replace('18022', String(port)) }));

test('подбор удобрения работает как раньше и ведёт к дозе для ячменя', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await expect(page.getByText('Рекомендуемое удобрение')).toBeVisible();
  await expect(page.getByText('на полевых опытах не проверена')).toBeVisible();
  await expect(page.getByRole('button', { name: /Рассчитать дозу азота/ })).toBeHidden();
  await page.locator('select[name=cropType]').selectOption('Barley');
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await page.getByRole('button', { name: 'Рассчитать дозу азота для ячменя' }).click();
  await expect(page.getByLabel('Культура')).toHaveValue('spring_barley');
});

test('совет совпадает с ответом сервиса и попадает в историю один раз', async ({ page }) => {
  await openNitrogen(page);
  for (let i = 0; i < 2; i += 1) {
    await advice(page).getByRole('button', { name: 'Рассчитать' }).click();
    await expect(advice(page).getByRole('slider')).toHaveAttribute('aria-valuetext', '5 %, дозы 55, 70, 95 кг/га');
    if (i === 0) {
      await page.reload();
      await page.getByRole('button', { name: 'Доза азота', exact: true }).click();
    }
  }
  const { id } = await page.request.post('http://127.0.0.1:18021/v1/advice', { data: {} }).then((r) => r.json());
  const choice = (await page.request.get(`http://127.0.0.1:18021/v1/runs/${id}`).then((r) => r.json())).result.choices[4];
  const cells = await advice(page).locator('tbody tr').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('td > span:last-child')].map((c) => c.textContent)));
  expect(cells).toEqual(choice.plans.map((p: { outcomes: { leached_kg_n_ha: number }[] }) => p.outcomes.map((o) => `${ru(o.leached_kg_n_ha, 1)}\u00a0кг`)));
  await expect(advice(page).getByText(/^152\u00a0кг карбамида/)).toBeVisible(); // 70 / 0,46
  await expect(section(page, 'История расчётов').getByRole('button', { name: /Совет о дозе, опорное поле/ })).toHaveCount(1);
});

test('прошлый сезон открывается по датам, будущее заранее не видно', async ({ page }) => {
  await openNitrogen(page);
  await season(page).getByLabel('Год').selectOption('2017');
  await season(page).getByRole('button', { name: 'Начать' }).click();
  // diplom/results/realtime, 2017 год, дозы 60 + 10: ожидается 15,0; 12,7; 17,3; итог 19,0
  await expect(season(page).getByText('Сегодня 29 мая 2017 года')).toBeVisible({ timeout: 40_000 });
  await expect(season(page).getByText(/^ожидается 15,0/)).toBeVisible();
  await expect(season(page).getByText('31 июля.')).toBeHidden();
  await expect(season(page).getByText('Расчётный итог года')).toBeHidden();
  await season(page).getByRole('button', { name: 'К следующей дате' }).click();
  await expect(season(page).getByText(/^ожидается 12,7/)).toBeVisible();
  await expect(season(page).getByText('Уточнение на эту дату статистически не подтверждено.')).toBeVisible();
  await season(page).getByRole('button', { name: 'К следующей дате' }).click();
  await expect(season(page).getByText(/^ожидается 17,3, от 14,3 до 19,8/)).toBeVisible();
  await season(page).getByRole('button', { name: 'К концу кампании' }).click();
  await expect(season(page).getByText('Расчётный итог года: 19,0 кг/га.')).toBeVisible();
  await expect(section(page, 'История расчётов').getByRole('listitem').filter({ hasText: 'Сезон 2017 года' })).toContainText('готов');
});

test('для другой культуры есть объяснение, а не расчёт', async ({ page }) => {
  await openNitrogen(page);
  await page.getByLabel('Культура').selectOption('winter_barley');
  await expect(page.getByText('Для других культур расчёта нет')).toBeVisible();
  await expect(advice(page)).toBeHidden();
});

test('поле вне Беларуси отклоняется с причиной', async ({ page }) => {
  await openNitrogen(page);
  await page.getByRole('button', { name: 'Выбрать другое поле' }).click();
  await page.getByLabel('Широта').fill('50,5');
  await page.getByLabel('Долгота').fill('30');
  await page.getByLabel(/минеральной почве/).check();
  await page.getByRole('button', { name: 'Взять это поле' }).click();
  await expect(page.getByRole('alert')).toContainText('вне её границ');
});

test('без сервиса дозы открывается история и работает подбор удобрения', async ({ page }) => {
  await useServer(page, 18023);
  await openNitrogen(page);
  await expect(page.getByRole('alert')).toContainText('Новые расчёты недоступны');
  await expect(advice(page)).toBeHidden();
  await page.getByRole('button', { name: /Совет о дозе, опорное поле/ }).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await page.getByRole('button', { name: 'Подбор удобрения' }).click();
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await expect(page.getByText('Рекомендуемое удобрение')).toBeVisible();
});

test('без адреса сервиса раздел отключён', async ({ page }) => {
  await useServer(page, 18024);
  await openNitrogen(page);
  await expect(page.getByText('Расчёт дозы азота не подключён.')).toBeVisible();
});

test('на телефоне ничего не шире экрана', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openNitrogen(page);
  await advice(page).getByRole('button', { name: 'Рассчитать' }).click();
  await expect(advice(page).getByRole('slider')).toBeVisible();
  const widest = await page.locator('section, section > div, .advice td').evaluateAll((all) => Math.max(...all.map((e) => e.getBoundingClientRect().right)));
  expect(widest).toBeLessThanOrEqual(360);
});
