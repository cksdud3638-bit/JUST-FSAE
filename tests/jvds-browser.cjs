// Run from the repository root with Playwright and Chromium installed.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');

async function run() {
  const server = spawn(process.execPath, ['tests/serve.cjs'], {
    env: { ...process.env, JUST_TEST_PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const [address] = await once(server.stdout, 'data');
    const base = address.toString().trim().split(' ').at(-1) + '/JUST-FSAE/';
    browser = await chromium.launch({ executablePath: process.env.JVDS_CHROMIUM,
      args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const failures = [];
    async function context(options = {}) {
      const ctx = await browser.newContext(options);
      const mock = readFileSync('tests/mock-firebase.js', 'utf8');
      await ctx.route(/https:\/\/www\.gstatic\.com\/firebasejs\//, route => route.fulfill({
        status: 200, contentType: 'text/javascript',
        body: route.request().url().includes('firebase-app-compat') ? mock : '',
      }));
      await ctx.route('**/js/auth-config.js', route => route.fulfill({
        status: 200, contentType: 'text/javascript', body: 'const JUST_AUTH_CONFIG={teamEmail:"local-test@example.invalid"};',
      }));
      if (process.env.JVDS_CHART_SCRIPT) await ctx.route('https://cdn.jsdelivr.net/npm/chart.js@**', route =>
        route.fulfill({ status: 200, contentType: 'text/javascript', path: process.env.JVDS_CHART_SCRIPT }));
      await ctx.route('https://fonts.googleapis.com/**', route => route.fulfill({ body: '', contentType: 'text/css' }));
      await ctx.route('https://cdnjs.cloudflare.com/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
      ctx.on('page', page => {
        page.on('pageerror', error => failures.push(error.message));
        page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
        page.on('response', response => { if (response.status() >= 400 && response.url().startsWith(base)) failures.push(response.url()); });
      });
      return ctx;
    }
    const desktop = await context({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const page = await desktop.newPage();
    page.setDefaultTimeout(10000);
    const simulate = base + 'simulator/';
    const exact = name => page.getByRole('button', { name, exact: true });
    const heading = name => page.getByRole('heading', { name, exact: true });
    const view = name => page.locator(`#navigation [data-view="${name}"]`).click();
    const login = async (page, value) => {
      await page.locator('#auth-password').fill(value);
      await page.locator('#auth-submit').click();
    };
    await page.goto(simulate + '#lap');
    await page.locator('#auth-form').waitFor();
    assert.equal(await page.locator('#auth-app').isVisible(), false);
    await login(page, 'bad-pass');
    await page.getByText(/로그인하지 못했습니다/).waitFor();
    await page.getByRole('link', { name: '통합관리시스템으로 돌아가기' }).click();
    await page.waitForURL(base);
    await login(page, 'local-test-only');
    await page.locator('#auth-app').waitFor();
    const tabRows = page.locator('.tabs-bar .tab-btn');
    assert.equal(await tabRows.count(), 9);
    for (let i = 0; i < 8; i++) {
      await tabRows.nth(i).click();
      assert.equal(await tabRows.nth(i).evaluate(node => node.classList.contains('active')), true);
    }
    await page.getByText('라디에이터 방열량 계산기 (ε-NTU 법)').waitFor();
    await tabRows.nth(2).click();
    await page.locator('#tab-driving.active').waitFor();
    await tabRows.nth(4).click();
    await page.getByTitle('기존 서스펜션 암').waitFor();
    await tabRows.nth(0).click();
    const readLegacy = () => page.evaluate(() => {
      const { lastSave, lastModifier, radiatorFan, ...data } = JSON.parse(localStorage.getItem('just-inspection-test-v2'));
      return data;
    });
    const legacyData = await readLegacy();
    await tabRows.nth(8).click();
    await page.waitForURL(simulate);
    await heading('대시보드').waitFor();
    assert.match(await page.locator('#panel').innerText(), /미계산/);
    await exact('예제 차량·트랙').click();
    await page.getByText('예제 · 가상 데이터', { exact: true }).waitFor();
    await exact('성능 해석 실행').click();
    await page.getByText('성능 해석을 저장했습니다.', { exact: true }).waitFor();
    assert.match(await page.locator('#panel').innerText(), /141\.11/);
    assert.deepEqual(await readLegacy(), legacyData);

    await view('setup');
    const engine = page.getByLabel('엔진 CSV 가져오기');
    await engine.setInputFiles({ name: 'dyno.csv', mimeType: 'text/csv', buffer: Buffer.from('rpm,torque_nm\n2000,20\n6000,41\n12000,29\n') });
    await exact('현재 입력을 새 모델로 복제').click();
    await page.getByText(/차량을 저장했습니다/).waitFor();
    assert.equal(await page.locator('#vehicle-select option').count(), 3);
    const exportVehicle = page.waitForEvent('download');
    await exact('차량 JSON 다운로드').click();
    const model = JSON.parse(readFileSync(await (await exportVehicle).path(), 'utf8'));
    assert.equal(model.type, 'jvds-vehicle');
    assert.equal(model.vehicle.engine.length, 3);
    await view('power');
    await exact('파워트레인 해석 실행').click();
    await heading('기어별 최대 가속도 · 접지·저항 반영').waitFor();
    const png = page.waitForEvent('download');
    await exact('PNG').first().click();
    assert.equal((await png).suggestedFilename(), 'jvds-graph.png');
    await view('dynamics');
    await exact('동역학 계산').click();
    await heading('G-G Diagram · 속도 고정').waitFor();
    await view('lap');
    await exact('입력한 트랙으로 랩 계산').click();
    await page.getByText('랩 해석을 완료하고 트랙과 해석 결과를 저장했습니다.', { exact: true }).waitFor();
    await exact('재생').click();
    await exact('일시정지').click();
    const csv = page.waitForEvent('download');
    await exact('랩 결과 CSV 다운로드').click();
    assert.equal((await csv).suggestedFilename(), 'jvds-lap.csv');
    assert.match(readFileSync(await (await csv).path(), 'utf8'), /^time_s,distance_m/);
    await page.reload();
    await heading('주행 시뮬레이션').waitFor();
    await heading('랩 G-G Diagram').waitFor();

    await view('suspension');
    await exact('예제 하드포인트').click();
    await page.getByText('최대 링크 잔차').waitFor();
    await page.getByLabel('휠 트래블 (mm)').focus();
    await page.keyboard.press('ArrowRight');
    await exact('캠버 게인 · 범프 스티어 곡선').click();
    await heading('휠 이동에 따른 캠버 및 토').waitFor();
    await view('optimization');
    await exact('스윕 실행').click();
    await heading('설계 스윕 결과').waitFor();
    await page.getByLabel('기준 모델').selectOption({ index: 1 });
    await exact('두 차량 비교').click();
    await heading('설계안 성능 차이').waitFor();

    await view('data');
    await page.getByLabel('로그 파일').setInputFiles({ name: 'track-log.csv', mimeType: 'text/csv',
      buffer: Buffer.from('time_s,speed_kmh,ax_g,ay_g,lat,lon\n0,30,0.2,0.2,35,127\n1,35,0.25,0.25,35.00003,127.00004\n2,40,0.3,,35.00005,127.00008') });
    await exact('실차 로그 분석').click();
    await heading('실측 G-G Diagram').waitFor();
    await page.getByLabel('현재 차량의 랩 결과 비교').check();
    await exact('그래프 갱신').click();
    await heading('모델 오차 · 속도').waitFor();
    await exact('매핑과 원본 로그 저장').click();
    await page.getByText('실차 로그를 저장했습니다.').waitFor();
    await exact('선택 로그 열기').click();
    await heading('CSV 채널 매핑').waitFor();
    await view('reference');
    await heading('참고 문헌').waitFor();
    if (process.env.JVDS_SCREENSHOT) {
      await view('dashboard');
      await page.screenshot({ path: process.env.JVDS_SCREENSHOT, fullPage: true });
    }

    await page.getByRole('link', { name: /통합관리시스템/ }).click();
    await page.waitForURL(base);
    await page.locator('#tab-home.active').waitFor();
    await page.locator('#auth-logout').click();
    await page.locator('#auth-form').waitFor();
    await page.goto(simulate);
    assert.equal(await page.locator('#auth-app').isVisible(), false);
    await desktop.close();

    for (const [key, value, message] of [
      ['just-test-member', 'denied', /팀 접근 권한이 없는 계정/],
      ['just-test-provider', 'anonymous', /팀 비밀번호로 로그인하세요/],
    ]) {
      const denied = await context();
      await denied.addInitScript(([key, value]) => {
        if (location.hostname !== '127.0.0.1') return;
        sessionStorage.setItem('just-test-auth', 'yes'); sessionStorage.setItem(key, value);
      }, [key, value]);
      const visitor = await denied.newPage();
      await visitor.goto(simulate);
      await visitor.getByText(message).waitFor();
      assert.equal(await visitor.locator('#auth-app').isVisible(), false);
      assert.deepEqual(await visitor.evaluate(() => indexedDB.databases()), []);
      await denied.close();
    }

    const mobile = await context(devices['iPhone 13']);
    const phone = await mobile.newPage();
    await phone.goto(simulate);
    await login(phone, 'local-test-only');
    await phone.getByRole('heading', { name: '대시보드' }).waitFor();
    await phone.locator('#menu-toggle').click();
    await phone.locator('#navigation [data-view="setup"]').click();
    await phone.getByRole('heading', { name: '차량 파라미터' }).waitFor();
    assert.equal(await phone.locator('body').evaluate(node => node.scrollWidth <= innerWidth), true);
    await phone.locator('#menu-toggle').click();
    await phone.getByRole('link', { name: /통합관리시스템/ }).click();
    await phone.waitForURL(base);
    await mobile.close();

    assert.deepEqual(failures, []);
    console.log('JVDS 브라우저 검증 통과 · PC/모바일, 8개 기존 탭, 인증/거부/복귀, 계산, CSV·PNG, 새로고침, 콘솔');
  } finally {
    await browser?.close();
    server.kill();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
