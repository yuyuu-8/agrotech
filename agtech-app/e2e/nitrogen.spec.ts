import { expect, type Page, test } from '@playwright/test';

const ru = (value: number, digits = 0) => value.toLocaleString('ru', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const section = (page: Page, name: string) => page.getByRole('region', { name });
const advice = (page: Page) => section(page, 'Сколько внести');
const season = (page: Page) => section(page, 'Прошлый сезон по шагам');

async function openNitrogen(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Доза азота', exact: true }).click();
}

async function openFertilizer(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Подбор удобрения' }).click();
}

/** Тот же сайт с другим экземпляром сервера AgroTech. */
const useServer = (page: Page, port: number) =>
  page.route('http://127.0.0.1:18022/**', (route) => route.continue({ url: route.request().url().replace('18022', String(port)) }));

test('подбор удобрения работает как раньше и ведёт к дозе для ячменя', async ({ page }) => {
  await openFertilizer(page);
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await expect(page.getByText('Рекомендуемое удобрение')).toBeVisible();
  await expect(page.getByText('Сильнее всего повлияло: Азот')).toBeVisible();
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
  await expect(season(page).getByText('статистически не подтвердилось')).toBeVisible();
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
  await expect(advice(page).getByRole('button', { name: 'Рассчитать' })).toBeDisabled();
  await page.getByRole('button', { name: /Совет о дозе, опорное поле/ }).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await page.getByRole('button', { name: 'Подбор удобрения' }).click();
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await expect(page.getByText('Рекомендуемое удобрение')).toBeVisible();
});

test('без адреса сервиса раздел отключён', async ({ page }) => {
  await useServer(page, 18024);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Получить рекомендацию' })).toBeVisible(); // сайт открывается на том, что работает
  await expect(page.getByRole('button', { name: 'Сравнение вариантов' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Доза азота', exact: true }).click();
  await expect(page.getByText('Расчёт дозы азота не подключён.')).toBeVisible();
});

test('сайт открывается на дозе азота, и пшеница в подборе удобрения её не закрывает', async ({ page }) => {
  await page.goto('/');
  await expect(advice(page).getByRole('button', { name: 'Рассчитать' })).toBeEnabled();
  await page.getByRole('button', { name: 'Подбор удобрения' }).click();
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click(); // по умолчанию пшеница
  await expect(page.getByText('Рекомендуемое удобрение')).toBeVisible();
  await page.getByRole('button', { name: 'Доза азота', exact: true }).click();
  await expect(advice(page).getByRole('button', { name: 'Рассчитать' })).toBeVisible();
});

test('точка на карте попадает в координаты и требует подтвердить почву', async ({ page }) => {
  await openNitrogen(page);
  await page.getByRole('button', { name: 'Выбрать другое поле' }).click();
  const map = page.getByRole('application', { name: /Карта/ });
  await expect(map.locator('canvas')).toBeVisible();
  await expect.poll(() => map.evaluate((box) => box.clientWidth - box.querySelector('canvas')!.clientWidth)).toBe(0); // карта во всю рамку
  await page.getByLabel(/минеральной почве/).check();
  await map.click({ position: { x: 300, y: 160 } });
  await expect(page.getByLabel('Широта')).toHaveValue(/^5[1-6],\d+$/);
  await expect(page.getByLabel('Долгота')).toHaveValue(/^2\d(,\d+)?$/);
  await expect(page.getByLabel(/минеральной почве/)).not.toBeChecked();
});

test('на общем сайте поле выбирают из готовых', async ({ page }) => {
  const points = [
    { id: 'reference', name: 'опорное поле под Минском', lat: 53.9, lon: 27.57 },
    { id: '52.189_23.779_field', name: 'поле у города Брест', lat: 52.189, lon: 23.779, first_year: 2014 },
  ];
  await page.route('**/nitrogen/status/', async (route) => {
    const status = await (await route.fetch()).json();
    await route.fulfill({ json: { ...status, limits: { ...status.limits, points } } });
  });
  await openNitrogen(page);
  const picker = page.getByRole('combobox', { name: /^Поле/ });
  await expect(picker).toHaveValue('reference');
  await expect(page.getByRole('button', { name: 'Выбрать другое поле' })).toHaveCount(0);
  await expect(season(page).getByLabel('Год').locator('option')).toHaveCount(36);
  const map = page.getByRole('application', { name: /Карта/ });
  await expect(map.locator('canvas')).toBeVisible();
  await expect.poll(() => map.evaluate((box) => box.clientWidth - box.querySelector('canvas')!.clientWidth)).toBe(0);
  await map.click({ position: { x: 60, y: 300 } }); // юго-запад: ближе всего Брест
  await expect(picker).toHaveValue('52.189_23.779_field');
  await expect(season(page).getByLabel('Год').locator('option')).toHaveCount(12);
});

test('сравнение вариантов открывается на том же сайте целиком', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Сравнение вариантов' }).click();
  const frame = page.frameLocator('iframe[title="Сравнение вариантов"]');
  await expect(frame.getByText(/^Проверено 60, лучших \d+$/)).toBeVisible({ timeout: 40_000 });
  await expect(frame.getByText('опорное поле под Минском')).toBeVisible();
  await expect(frame.getByRole('heading', { name: 'Сколько азота внести' })).toHaveCount(0); // совет уже есть на первой вкладке
  // Вторая полоса прокрутки не нужна: рамка высотой со страницу.
  await expect.poll(() => page.frames()[1].evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
});

test('на телефоне ничего не шире экрана', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openNitrogen(page);
  await advice(page).getByRole('button', { name: 'Рассчитать' }).click();
  await expect(advice(page).getByRole('slider')).toBeVisible();
  const table = advice(page).locator('table');
  await expect(table.locator('td')).toHaveCount(9);
  const right = await advice(page).locator('td, th, p, label').evaluateAll((all) => Math.max(...all.map((e) => e.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(360 - 16); // поле карточки
  for (const name of ['Подбор удобрения', 'Сравнение вариантов']) {
    await page.getByRole('button', { name }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  }
});

test('открытый результат не исчезает, когда сервис перестал отвечать', async ({ page }) => {
  let down = false;
  await page.route('**/nitrogen/status/', (route) => (down ? route.abort() : route.continue()));
  await openNitrogen(page);
  await advice(page).getByRole('button', { name: 'Рассчитать' }).click();
  await expect(advice(page).getByRole('slider')).toBeVisible();
  down = true;
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toContainText('Новые расчёты недоступны');
  await expect(advice(page).getByRole('slider')).toBeVisible();
  // Состояние спрашивают снова, пока сервис не ответит, даже если один запрос не удался совсем.
  await page.unroute('**/nitrogen/status/');
  await expect(page.getByRole('alert')).toBeHidden();
  // Подбор удобрения для ячменя не сбрасывает раздел.
  await page.getByRole('button', { name: 'Подбор удобрения' }).click();
  await page.locator('select[name=cropType]').selectOption('Barley');
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  await page.getByRole('button', { name: 'Рассчитать дозу азота для ячменя' }).click();
  await expect(advice(page).getByRole('slider')).toBeVisible();
});

test('для непроверенного поля нет выводов, проверенных на опорном', async ({ page }) => {
  await page.route(/nitrogen\/(seasons|runs\/[0-9a-f-]+)\/$/, async (route) => {
    const run = await (await route.fetch()).json();
    run.result?.steps?.forEach((s: { coverage: number | null }) => (s.coverage = null));
    await route.fulfill({ json: run });
  });
  await openNitrogen(page);
  await season(page).getByRole('button', { name: 'Начать' }).click();
  await expect(season(page).getByText('Точность такого расчёта проверена только для опорного поля')).toBeVisible({ timeout: 40_000 });
  for (const name of ['К следующей дате', 'К следующей дате', 'К концу кампании']) await season(page).getByRole('button', { name }).click();
  await expect(season(page).getByText(/На опорном поле|в проверке/i)).toHaveCount(0);
  await expect(season(page).getByRole('status')).toBeFocused();
});

test('в тёмной теме текст виден', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openFertilizer(page);
  await page.locator('select[name=cropType]').selectOption('Barley');
  await page.getByRole('button', { name: 'Получить рекомендацию' }).click();
  const enter = page.getByRole('button', { name: 'Рассчитать дозу азота для ячменя' });
  await expect(enter).toBeVisible();
  /** Контраст текста с ближайшим непрозрачным фоном (WCAG). */
  const contrast = (selector: ReturnType<Page['locator']>) =>
    selector.evaluateAll((all) =>
      all.map((element) => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
        const light = (c: number[]) => c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        let node: Element | null = element;
        while (node && (rgb(getComputedStyle(node).backgroundColor)[3] ?? 1) === 0) node = node.parentElement;
        const [a, b] = [light(rgb(getComputedStyle(element).color)), light(node ? rgb(getComputedStyle(node).backgroundColor) : [255, 255, 255])].sort((x, y) => y - x);
        return { text: element.textContent!.slice(0, 40), ratio: (a + 0.05) / (b + 0.05) };
      }).filter((r) => r.ratio < 4.5),
    );
  expect(await contrast(enter)).toEqual([]);
  await enter.click();
  await expect(season(page)).toBeVisible();
  expect(await contrast(page.locator('section p, section h2, section h3, section label, section button:enabled'))).toEqual([]);
  await page.getByLabel('Культура').selectOption('other');
  expect(await contrast(page.locator('section p'))).toEqual([]);
});
