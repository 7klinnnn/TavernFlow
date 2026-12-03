import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium, devices, webkit } from 'playwright';

const browserName = process.env.BENCH_BROWSER || 'chromium';
const browserType = { chromium, webkit }[browserName];
assert.ok(browserType, 'BENCH_BROWSER must be chromium or webkit');
const cpuThrottle = browserType === chromium ? Number(process.env.CPU_RATE || '4') : null;

const revision = '223be954afa7b60c8637a44a43319524a185ea11';
const source = resolve(process.env.TT_SOURCE || `.upstream/${revision}`);
const tests = resolve('tests');
if (!process.env.TT_SOURCE) {
    const fetch = spawnSync('bash', ['tests/fetch-upstream.sh'], { stdio: 'inherit' });
    assert.equal(fetch.status, 0, 'Unable to fetch the pinned TauriTavern source');
}

const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    const root = pathname.startsWith('/upstream/') ? resolve(source, 'src') : tests;
    const path = resolve(root, pathname.replace(/^\/(upstream\/|tests\/)?/, ''));
    const html = path === resolve(tests, 'fixture.html');
    const fixtureScript = path === resolve(tests, 'scenario.js');
    const upstreamScript = root !== tests && path.startsWith(root + sep) && path.endsWith('.js');
    if (!html && !fixtureScript && !upstreamScript) {
        res.writeHead(404).end();
        return;
    }
    try {
        const content = await readFile(path);
        res.writeHead(200, { 'content-type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
        res.end(content);
    } catch {
        res.writeHead(404).end();
    }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/tests/fixture.html`;
const repetitions = Number(process.env.BENCH_REPS || '3');
assert.ok(Number.isInteger(repetitions) && repetitions > 0);
let browser;
const results = [];
const transactions = {};
try {
    browser = await browserType.launch({ executablePath: browserType === chromium ? process.env.CHROMIUM_PATH : undefined });
    const context = await browser.newContext(devices['iPhone 15']);
    await context.route('**/*', route => route.request().url().startsWith(url.replace('/tests/fixture.html', '/'))
        ? route.continue() : route.abort());
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const cdp = browserType === chromium ? await context.newCDPSession(page) : null;
    if (cdp) {
        await cdp.send('Performance.enable');
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }

    const getMetrics = async () => cdp && Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]),
    );
    const heapAndDom = async () => cdp && ({
        ...(await cdp.send('Runtime.getHeapUsage')),
        ...(await cdp.send('Memory.getDOMCounters')),
    });

    for (const history of [10, 30, 80, 200]) {
        for (let repeat = 0; repeat < repetitions; repeat++) {
            const modes = repeat % 2 ? ['managed', 'eager'] : ['eager', 'managed'];
            for (const mode of modes) {
                await page.goto(url);
                await page.waitForFunction(() => typeof window.runAdmission === 'function');
                await cdp?.send('HeapProfiler.collectGarbage');
                const baseline = await heapAndDom();
                const before = await getMetrics();
                const data = await page.evaluate(([n, m]) => window.runAdmission(n, m), [history, mode]);
                const after = await getMetrics();
                const attached = await heapAndDom();
                assert.equal(data.historyStateAfterReturn, mode === 'eager' ? 1 : 0);
                assert.equal(data.rememberedAtTail, mode === 'eager' ? '1' : null);
                assert.equal(data.peak, mode === 'eager' ? 18 : 8);
                assert.equal(data.cleanupFailures, 0);
                assert.equal(await page.evaluate(() => window.cleanupFixture()), 0);
                await cdp?.send('HeapProfiler.collectGarbage');
                const cleaned = await heapAndDom();
                const chromiumMetrics = cdp ? {
                    elapsedLayoutMs: (after.LayoutDuration - before.LayoutDuration) * 1000,
                    elapsedStyleMs: (after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000,
                    layoutCount: after.LayoutCount - before.LayoutCount,
                    scriptMs: (after.ScriptDuration - before.ScriptDuration) * 1000,
                    heapActiveDeltaBytes: attached.usedSize - baseline.usedSize,
                    heapAfterCleanupDeltaBytes: cleaned.usedSize - baseline.usedSize,
                    documentsActive: attached.documents,
                    documentsAfterCleanup: cleaned.documents,
                    browserDomNodesActive: attached.nodes,
                    jsEventListenersAfterCleanup: cleaned.jsEventListeners,
                } : {};
                const row = { history, repeat, mode, ...data, ...chromiumMetrics };
                results.push(row);
                console.log(history, mode, repeat + 1, Math.round(row.finalReadyMs), row.peak, row.historyStateAfterReturn);
            }
        }
    }
    for (const policy of ['control', 'transaction']) {
        await page.goto(url);
        await page.waitForFunction(() => typeof window.runTransaction === 'function');
        transactions[policy] = await page.evaluate(policy => window.runTransaction(policy), policy);
        assert.equal(transactions[policy].iframeNodeSame, true);
    }
    assert.deepEqual(transactions.control, { iframeNodeSame: true, documentSame: true, counterAfter: '1', loads: 1 });
    assert.deepEqual(pageErrors, []);
    const output = {
        browserName, browser: browser.version(), revision, repetitions, cpuThrottle, transactions, results,
    };
    await writeFile(process.env.BENCH_OUTPUT || 'results.local.json', JSON.stringify(output, null, 2) + '\n');
    console.log(JSON.stringify(transactions));
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
