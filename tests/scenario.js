import { createRuntimeAdmission } from '/upstream/tauri/main/services/chat-surface/runtime-admission.js';
import { createResourceLease } from '/upstream/tauri/main/services/chat-surface/resource-lease.js';
import { replaceMesTextHtmlPreservingEmbeddedRuntimes } from '/upstream/tauri/main/adapters/embedded-runtime/message-render-transaction.js';

const chat = document.querySelector('#chat');
const composer = document.querySelector('textarea');
const source = '<!doctype html><html><body><button type="button">0</button><section></section></body></html>';
const narrative = '走过长廊，雨水从屋檐滑落。灯下的书页翻过一面。'.repeat(12);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

async function waitFor(predicate) {
    const deadline = performance.now() + 9000;
    while (!predicate()) {
        if (performance.now() >= deadline) throw new Error('Fixture timed out');
        await frame();
    }
}

const panel = `<!doctype html><meta charset="utf-8">
<style>
body { margin: 0; font: 13px system-ui; }
section { display: grid; grid-template-columns: repeat(3, 1fr); }
article { border: 1px solid #ccc; border-radius: 6px; margin: 2px; padding: 3px; }
</style>
<button type="button">0</button><section></section>
<script>
const button = document.querySelector('button');
button.onclick = () => { button.textContent = String(Number(button.textContent) + 1); };
const fragment = document.createDocumentFragment();
for (let index = 0; index < 78; index++) {
    const card = document.createElement('article');
    card.innerHTML = '<details><summary>档案</summary><p>一段模拟状态</p></details><div><b>状态</b><span> 正常</span></div>';
    fragment.append(card);
}
const section = document.querySelector('section');
section.append(fragment);
const observer = new ResizeObserver(() => {
    if (frameElement?.isConnected) frameElement.style.height = Math.min(175, section.scrollHeight + 24) + 'px';
});
observer.observe(document.body);
document.documentElement.dataset.ready = 'true';
<\/script>`;

function addMessage(text) {
    const element = document.createElement('article');
    element.className = 'mes';
    const content = document.createElement('div');
    content.className = 'mes_text';
    content.textContent = text;
    element.append(content);
    chat.append(element);
    return { element, content };
}

function createStats() {
    const tasks = [];
    const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
        ? new PerformanceObserver(list => tasks.push(...list.getEntries()))
        : null;
    observer?.observe({ type: 'longtask' });
    const gaps = [];
    let previous;
    let handle = requestAnimationFrame(tick);
    function tick(now) {
        if (previous !== undefined) gaps.push(now - previous);
        previous = now;
        handle = requestAnimationFrame(tick);
    }
    return () => {
        cancelAnimationFrame(handle);
        if (observer) {
            tasks.push(...observer.takeRecords());
            observer.disconnect();
        }
        const p95 = gaps.sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)] || 0;
        return {
            longTasks: observer ? tasks.length : null,
            longTaskMs: observer ? tasks.reduce((sum, task) => sum + task.duration, 0) : null,
            frameP95Ms: p95,
            slowFrames: gaps.filter(gap => gap > 25).length,
        };
    };
}

function runtimeHarness(mode) {
    let mounts = 0;
    let peak = 0;
    let revokes = 0;
    let measuredRegisterMs = 0;
    let frameCount = 0;
    const records = [];
    const admission = createRuntimeAdmission({
        activate(_record, { slot }, lease) {
            const iframe = document.createElement('iframe');
            iframe.title = '模拟状态栏';
            iframe.srcdoc = panel;
            slot.append(iframe);
            mounts++;
            peak = Math.max(peak, ++frameCount);
            lease.add(() => {
                iframe.remove();
                revokes++;
                frameCount--;
            });
        },
        assertCandidate(record, candidate) {
            if (!record.content.contains(candidate.slot) || !candidate.slot.isConnected) throw new Error('Invalid slot');
        },
        runScheduled(callback) { callback(); },
        onFault(error) { throw error; },
    });
    admission.configure(mode);

    function register(message, count) {
        const record = {
            ...message, mountKey: String(records.length), contentLease: createResourceLease(),
        };
        records.push(record);
        const candidates = Array.from({ length: count }, () => {
            const slot = document.createElement('div');
            slot.className = 'slot';
            record.content.append(slot);
            return { record, candidate: { slot, participantId: 'fixture/panel' } };
        });
        const started = performance.now();
        admission.register(candidates);
        measuredRegisterMs += performance.now() - started;
        return record;
    }

    function demand(order, suspended = false) {
        if (mode === 'managed') admission.setDemand(order.map(record => record.mountKey), { suspended });
    }

    function cleanup() {
        for (const record of records.splice(0)) record.contentLease.close();
        admission.dispose();
        chat.replaceChildren();
        if (frameCount !== 0) throw new Error('Fixture iframe leak');
    }

    return { register, demand, cleanup, snapshot: () => ({ mounts, peak, revokes, frameCount, measuredRegisterMs }) };
}

function buttonFor(record) {
    return record.content.querySelector('iframe')?.contentDocument?.querySelector('button');
}

function allPanelsReady() {
    return Array.from(chat.querySelectorAll('iframe')).every(frameElement =>
        frameElement.contentDocument?.documentElement?.dataset.ready === 'true');
}

window.runAdmission = async (history, mode) => {
    let cleanupFailures = 0;
    for (let cycle = 0; cycle < 2; cycle++) {
        const harness = runtimeHarness(mode);
        for (let i = 0; i < history - 1; i++) addMessage(narrative);
        const record = harness.register(addMessage(narrative), 2);
        harness.demand([record]);
        await waitFor(() => buttonFor(record) && allPanelsReady());
        harness.cleanup();
        if (chat.childElementCount !== 0) cleanupFailures++;
    }

    const harness = runtimeHarness(mode);
    const historyPanels = [];
    for (let i = 0; i < history; i++) {
        const message = addMessage(narrative);
        if (i >= history - 5) historyPanels.push(harness.register(message, 2));
    }
    harness.demand(historyPanels);
    await waitFor(() => harness.snapshot().frameCount === (mode === 'managed' ? 8 : 10) && allPanelsReady());
    const previous = historyPanels[0];
    buttonFor(previous).click();
    if (buttonFor(previous).textContent !== '1') throw new Error('Interactive iframe did not initialize');

    const answer = addMessage('');
    for (let chunk = 0; chunk < 24; chunk++) {
        answer.content.textContent += '长回复模拟正文，包含人物动作、对话和场景。'.repeat(10);
        if (chunk % 6 === 0) await frame();
    }
    const streamLength = answer.content.textContent.length;
    const stats = createStats();
    await frame();
    const started = performance.now();
    chat.scrollTop = chat.scrollHeight;
    const final = harness.register(answer, 8);
    let resumedAt;
    for (let switchIndex = 0; switchIndex < 5; switchIndex++) {
        harness.demand([final, ...historyPanels], true);
        await delay(3);
        resumedAt = performance.now();
        harness.demand([final, ...historyPanels]);
    }
    await waitFor(() => final.content.querySelectorAll('iframe').length === 8 && allPanelsReady());
    const finalReadyMs = performance.now() - started;
    const finalAfterResumeMs = performance.now() - resumedAt;
    const finalButton = buttonFor(final);
    finalButton.click();
    if (finalButton.textContent !== '1') throw new Error('Final frame did not stay interactive');
    const rememberedAtTail = buttonFor(previous)?.textContent ?? null;
    harness.demand([...historyPanels, final]);
    composer.focus({ preventScroll: true });
    for (let i = 0; i < 12; i++) {
        chat.scrollTop = i % 2 ? chat.scrollHeight : 0;
        composer.value += '测';
        composer.dispatchEvent(new Event('input', { bubbles: true }));
        await frame();
    }
    await waitFor(() => buttonFor(previous) && allPanelsReady());
    if (composer.value !== '测'.repeat(12)) throw new Error('Composer content changed');
    await delay(50);
    const result = {
        ...stats(), ...harness.snapshot(), cleanupFailures, streamLength,
        historyStateAfterReturn: Number(buttonFor(previous).textContent),
        rememberedAtTail,
        finalAfterResumeMs,
        finalReadyMs,
        hostDomNodes: chat.querySelectorAll('*').length,
        activeFrames: chat.querySelectorAll('iframe').length,
    };
    window.cleanupFixture = () => {
        harness.cleanup();
        composer.value = '';
        return chat.querySelectorAll('iframe').length;
    };
    return result;
};

window.runTransaction = async (policy) => {
    const message = addMessage('');
    const code = document.createElement('code');
    code.textContent = source;
    const pre = document.createElement('pre');
    pre.append(code);
    const wrapper = document.createElement('div');
    wrapper.className = 'TH-render';
    wrapper.append(pre);
    message.content.append(wrapper);

    let loads = 0;
    const iframe = document.createElement('iframe');
    iframe.title = '模拟有状态前端';
    iframe.addEventListener('load', () => loads++);
    iframe.srcdoc = panel;
    wrapper.append(iframe);
    await waitFor(() => allPanelsReady() && loads === 1);
    const oldDocument = iframe.contentDocument;
    oldDocument.querySelector('button').click();

    const paragraph = document.createElement('p');
    paragraph.textContent = narrative;
    const nextMarkup = paragraph.outerHTML + pre.outerHTML;
    if (policy === 'transaction') {
        replaceMesTextHtmlPreservingEmbeddedRuntimes(message.element, nextMarkup);
    } else {
        message.content.prepend(paragraph);
    }
    await delay(150);
    await waitFor(allPanelsReady);
    return {
        iframeNodeSame: message.content.querySelector('iframe') === iframe,
        documentSame: iframe.contentDocument === oldDocument,
        counterAfter: iframe.contentDocument.querySelector('button').textContent,
        loads,
    };
};
