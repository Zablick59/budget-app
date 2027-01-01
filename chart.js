// The ring keeps its radius while sectors change angles and selection bubbles animate.
class BudgetChart {
    // Both lines fit inside a disk the width of the ring (42 logical pixels).
    // Allow a little clearance between that label and the sides of each sector.
    static labelFits(share) {
        return share >= Math.asin(22 / 90) / Math.PI;
    }

    static percentLabel(share) {
        const percent = share * 100;
        return percent > 0 && percent < 0.05 ? '<0,1%' : percent.toFixed(1).replace('.', ',') + '%';
    }

    static chartPercentLabel(share) {
        const label = BudgetChart.percentLabel(share);
        return label === '100,0%' ? '100%' : label;
    }

    constructor(canvas, onSelect) {
        this.canvas = canvas;
        this.onSelect = onSelect;
        this.items = [];
        this.frame = 0;
        this.size = 300;
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        canvas.addEventListener('click', event => this.selectAt(event));
        window.addEventListener('resize', () => this.paint());
    }

    update(data, total, selectedId, scope) {
        cancelAnimationFrame(this.frame);
        const previousItems = this.items;
        const old = new Map(previousItems.map(item => [item.id, item]));
        let angle = -Math.PI / 2;
        this.items = data.map(item => {
            const end = angle + (total > 0 ? item.amount / total * Math.PI * 2 : 0);
            const previous = old.get(item.id);
            const focus = item.id === selectedId ? 1 : 0;
            const opacity = selectedId === 'all' || focus ? 0.92 : 0.28;
            const next = { ...item, start: angle, end, focus: previous?.focus ?? 0,
                opacity: previous?.opacity ?? 0.92, targetFocus: focus, targetOpacity: opacity };
            next.fromFocus = next.focus;
            next.fromOpacity = next.opacity;
            next.path = new Path2D();
            next.path.arc(150, 150, 111, angle, end);
            next.path.arc(150, 150, 69, end, angle, true);
            next.path.closePath();
            const share = total > 0 ? item.amount / total : 0;
            next.labelFits = BudgetChart.labelFits(share);
            const label = BudgetChart.chartPercentLabel(share);
            const dpr = window.devicePixelRatio || 1;
            next.labelKey = JSON.stringify([item.icon, label, dpr]);
            next.label = previous?.labelKey === next.labelKey ? previous.label : this.makeLabel(item.icon, label, dpr);
            angle = end;
            return next;
        });
        this.drawOrder = [...this.items].sort((a, b) => a.targetFocus - b.targetFocus);
        this.total = total;
        this.selectedId = selectedId;
        this.scopeTransition = this.getScopeTransition(scope, previousItems);
        this.scope = scope;

        const transition = this.scopeTransition;
        const from = transition?.progress;
        const to = scope?.expanded ? 1 : 0;
        const duration = transition ? Math.max(120, 420 * Math.abs(to - from)) : 360;
        const start = performance.now();
        const animate = now => {
            const progress = this.reducedMotion.matches ? 1 : Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            this.items.forEach(item => {
                item.focus = item.fromFocus + (item.targetFocus - item.fromFocus) * eased;
                item.opacity = item.fromOpacity + (item.targetOpacity - item.fromOpacity) * eased;
            });
            if (transition) {
                transition.progress = from + (to - from) * progress * progress * (3 - 2 * progress);
                if (progress === 1) this.scopeTransition = null;
            }
            this.paint();
            if (progress < 1) this.frame = requestAnimationFrame(animate);
        };
        if (this.reducedMotion.matches) animate(start);
        else this.frame = requestAnimationFrame(animate);
    }

    getScopeTransition(scope, previousItems) {
        const previous = this.scope;
        if (this.reducedMotion.matches || !scope?.groupId ||
            scope.groupId !== previous?.groupId || scope.key !== previous.key) return null;

        const running = this.scopeTransition;
        if (!running && scope.expanded === previous.expanded) return null;
        const overview = scope.expanded ? (running?.overview ?? previousItems) : this.items;
        const details = scope.expanded ? this.items : (running?.details ?? previousItems);
        const gray = overview.at(-1);
        if (gray?.id !== scope.groupId || !details.length) return null;
        return { overview, details, gray, progress: running?.progress ?? Number(previous.expanded) };
    }

    makeLabel(icon, percent, dpr) {
        const image = document.createElement('canvas');
        image.width = image.height = Math.round(64 * dpr);
        const ctx = image.getContext('2d');
        ctx.scale(dpr, dpr);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#111';
        ctx.font = '24px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.fillText(icon, 32, 22, 32);
        ctx.font = '600 13px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(percent, 32, 45);
        return image;
    }

    geometry(item, start = item.start, end = item.end) {
        const mid = (start + end) / 2;
        const labelRadius = 90 + 10 * item.focus;
        return { mid, radius: 90, cx: 150, cy: 150, width: 42,
            x: 150 + Math.cos(mid) * labelRadius, y: 150 + Math.sin(mid) * labelRadius };
    }

    orderedItems() { return this.drawOrder || []; }

    paintSector(ctx, item, start, end, opacity) {
        if (opacity <= 0 || end <= start) return;
        ctx.globalAlpha = opacity;
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(150, 150, 111, start, end);
        ctx.arc(150, 150, 69, end, start, true);
        ctx.closePath();
        ctx.fill();
    }

    paintLabel(ctx, item, start = item.start, end = item.end, visibility = 1) {
        const g = this.geometry(item, start, end);
        if (item.focus > 0) {
            ctx.globalAlpha = item.focus * visibility;
            ctx.fillStyle = item.color;
            ctx.beginPath();
            ctx.arc(g.x, g.y, 32 * item.focus, 0, Math.PI * 2);
            ctx.fill();
        }
        const labelOpacity = visibility * (item.labelFits ? 1 : item.focus);
        if (labelOpacity <= 0) return;
        ctx.globalAlpha = labelOpacity * (item.opacity / 0.92);
        const size = 46 + 18 * item.focus;
        // Labels are cached, so animation frames only position and composite them.
        ctx.drawImage(item.label, g.x - size / 2, g.y - size / 2, size, size);
    }

    paintScopeTransition(ctx, { overview, details, gray, progress }) {
        // At zero, the children take up exactly the original gray wedge.
        // As they open, the main sectors give up the same amount of arc.
        const ringStart = -Math.PI / 2;
        const ringEnd = ringStart + Math.PI * 2;
        const shrink = 1 - progress;
        const boundary = ringStart + (gray.start - ringStart) * shrink;
        const detailScale = (ringEnd - boundary) / (ringEnd - ringStart);
        const overviewAngle = angle => ringStart + (angle - ringStart) * shrink;
        const detailAngle = angle => ringEnd + (angle - ringEnd) * detailScale;
        const colorFade = Math.min(1, progress * 1.4);
        const overviewLabelFade = Math.max(0, 1 - progress * 3);
        const detailLabelFade = Math.max(0, (progress - .55) / .45);

        for (const item of overview) {
            if (item === gray) break;
            this.paintSector(ctx, item, overviewAngle(item.start), overviewAngle(item.end), item.opacity);
        }
        this.paintSector(ctx, gray, boundary, ringEnd, gray.opacity * (1 - colorFade));
        for (const item of details) {
            this.paintSector(ctx, item, detailAngle(item.start), detailAngle(item.end), item.opacity * colorFade);
        }
        if (overviewLabelFade > 0) {
            for (const item of overview) {
                const start = item === gray ? boundary : overviewAngle(item.start);
                const end = item === gray ? ringEnd : overviewAngle(item.end);
                this.paintLabel(ctx, item, start, end, overviewLabelFade);
            }
        }
        if (detailLabelFade > 0) {
            for (const item of details) this.paintLabel(ctx, item, detailAngle(item.start), detailAngle(item.end), detailLabelFade);
        }
    }

    paint() {
        const ctx = this.canvas.getContext('2d');
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        const pixels = Math.round(this.size * dpr);
        if (this.canvas.width !== pixels || this.canvas.height !== pixels) {
            this.canvas.width = pixels;
            this.canvas.height = pixels;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, this.size, this.size);
        ctx.globalAlpha = 1;
        if (this.scopeTransition) {
            this.paintScopeTransition(ctx, this.scopeTransition);
            return;
        }
        if (!this.total || !this.items.length) {
            ctx.beginPath();
            ctx.arc(150, 150, 90, 0, Math.PI * 2);
            ctx.strokeStyle = '#e5e5ea';
            ctx.lineWidth = 42;
            ctx.stroke();
            return;
        }
        // Paint every fixed sector first so no neighbouring sector covers a bubble.
        this.items.forEach(item => {
            ctx.globalAlpha = item.opacity;
            ctx.fillStyle = item.color;
            ctx.fill(item.path);
        });
        this.orderedItems().forEach(item => this.paintLabel(ctx, item));
        ctx.globalAlpha = 1;
    }

    selectAt(event) {
        if (this.scopeTransition) return;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = (event.clientX - rect.left) * this.size / rect.width;
        const y = (event.clientY - rect.top) * this.size / rect.height;
        const item = [...this.orderedItems()].reverse().find(item => {
            const g = this.geometry(item);
            if (item.focus > 0 && Math.hypot(x - g.x, y - g.y) <= 32 * item.focus) return true;
            const distance = Math.hypot(x - g.cx, y - g.cy);
            if (Math.abs(distance - g.radius) > g.width / 2) return false;
            let angle = Math.atan2(y - g.cy, x - g.cx);
            if (angle < -Math.PI / 2) angle += 2 * Math.PI;
            return angle >= item.start && angle <= item.end;
        });
        if (item) this.onSelect(item.id);
    }
}

function trendBuckets(start, end) {
    const day = 86_400_000;
    const first = Date.parse(start);
    const days = (Date.parse(end) - first) / day + 1;
    if (days <= 140) {
        const step = days <= 31 ? 1 : 7;
        return {
            count: Math.ceil(days / step),
            caption: days === 1 ? 'За день' : step === 1 ? 'По дням' : 'По неделям',
            indexOf: date => Math.floor((Date.parse(date) - first) / (day * step)),
            labelAt: index => {
                const date = new Date(first + index * step * day);
                return `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
            }
        };
    }
    const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
    const firstMonth = monthIndex(start);
    const months = monthIndex(end) - firstMonth + 1;
    const step = Math.ceil(months / 24);
    return {
        count: Math.ceil(months / step),
        caption: step === 1 ? 'По месяцам' : `Шаг ${step} мес.`,
        indexOf: date => Math.floor((monthIndex(date) - firstMonth) / step),
        labelAt: index => {
            const month = firstMonth + index * step;
            return `${String(month % 12 + 1).padStart(2, '0')}.${String(Math.floor(month / 12)).slice(-2)}`;
        }
    };
}

class BudgetTrend {
    constructor(view, onSelect) {
        this.view = view;
        this.interval = view.querySelector('#analytics-trend-interval');
        this.total = view.querySelector('#analytics-trend-total');
        this.scope = view.querySelector('#analytics-trend-scope');
        this.plot = view.querySelector('#analytics-trend-plot');
        this.axisFormat = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 2 });
        new ResizeObserver(() => this.placeCallouts()).observe(this.plot);
        document.fonts?.ready.then(() => this.placeCallouts());
        this.plot.addEventListener('click', event => {
            const button = event.target.closest('.analytics-trend-callout');
            if (!button) return;
            const id = button.dataset.seriesId;
            onSelect(id);
            if (event.detail === 0) {
                const next = [...this.plot.querySelectorAll('.analytics-trend-callout')].find(entry => entry.dataset.seriesId === id);
                (next ?? this.total).focus({ preventScroll: true });
            }
        });
    }

    update(categories, total, selectedId, { start, end, transactions, expanded, groupId }) {
        const buckets = trendBuckets(start, end);
        this.interval.textContent = `${buckets.caption} · ₽`;
        this.total.textContent = `${chartRubles(total)} ₽`;
        this.total.disabled = !expanded;
        if (expanded) this.total.setAttribute('aria-label', `Вернуться к общему графику, ${this.total.textContent}`);
        else this.total.removeAttribute('aria-label');
        this.scope.hidden = !expanded;
        if (!categories.length) {
            this.plot.innerHTML = '<p class="analytics-trend-empty">Нет данных за этот период</p>';
            return;
        }

        const amounts = new Map(categories.map(item => [item.id, Array(buckets.count).fill(0)]));
        for (const tx of transactions) {
            const series = amounts.get(tx.categoryId) ?? amounts.get(groupId);
            if (series) series[buckets.indexOf(tx.date)] += FinanceData.cents(tx.amount);
        }
        const peaks = new Map([...amounts].map(([id, values]) => [id, values.indexOf(Math.max(...values))]));
        const maximum = Math.max(...[...peaks].map(([id, index]) => amounts.get(id)[index]));
        const top = maximum * 1.05;
        const stepBase = Math.max(1, top / 6);
        const magnitude = 10 ** Math.floor(Math.log10(stepBase));
        const step = [1, 2, 2.5, 5, 10].find(size => size * magnitude >= stepBase) * magnitude;

        const selected = id => id === selectedId;
        const series = [...categories].sort((a, b) => Number(selected(a.id)) - Number(selected(b.id)));
        const xAt = index => buckets.count === 1 ? 200 : 6 + index * 388 / (buckets.count - 1);
        const yAt = value => 152 - value * 144 / top;
        const lines = series.map(item => {
            const values = amounts.get(item.id);
            const points = values.map((value, i) => `${xAt(i).toFixed(2)} ${yAt(value).toFixed(2)}`);
            const stroke = escapeHTML(item.color);
            const muted = selectedId !== 'all' && !selected(item.id);
            const dots = values.map((value, i) => value > 0 && (i === peaks.get(item.id) || buckets.count <= 12 || selected(item.id))
                ? `<path d="M${points[i]}h.01" stroke-width="5"/>` : '').join('');
            return `<g class="analytics-trend-series${muted ? ' analytics-trend-muted' : ''}" data-series-id="${escapeHTML(item.id)}" stroke="${stroke}" stroke-linecap="round" stroke-linejoin="round" fill="none">
                <path d="M${points.join('L')}" stroke-width="${selected(item.id) ? 2.6 : 1.8}"/>${dots}
            </g>`;
        }).join('');
        const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
        const axis = ticks.map(value => `<span style="--tick:${yAt(value) / 1.6}%">${this.axisFormat.format(value / 100)}</span>`).join('');
        const grid = ticks.map(value => `<line x1="0" x2="400" y1="${yAt(value)}" y2="${yAt(value)}"/>`).join('');
        const labelCount = Math.min(4, buckets.count);
        const dates = Array.from({ length: labelCount }, (_, i) => {
            const index = labelCount === 1 ? 0 : Math.round(i * (buckets.count - 1) / (labelCount - 1));
            return `<span style="--tick:${xAt(index) / 4}%">${buckets.labelAt(index)}</span>`;
        }).join('');
        const callouts = categories.map(item => {
            const amount = FinanceData.cents(item.amount);
            const share = BudgetChart.chartPercentLabel(amount / total);
            const peak = peaks.get(item.id);
            const label = escapeHTML(`${item.name} · ${share} · ${chartRubles(amount)} ₽`);
            return `<button type="button" class="analytics-trend-callout" data-series-id="${escapeHTML(item.id)}" data-x="${xAt(peak)}" data-y="${yAt(amounts.get(item.id)[peak])}" aria-pressed="${selected(item.id)}" title="${label}" aria-label="${label}" style="--series-color:${escapeHTML(item.color)}">
                <span class="analytics-trend-callout-icon" aria-hidden="true">${escapeHTML(item.icon)}</span>
                <span class="analytics-trend-percent">${escapeHTML(share)}</span>
            </button>`;
        }).join('');
        this.plot.innerHTML = `<div class="analytics-trend-grid">
            <div class="analytics-trend-axis">${axis}</div>
            <div class="analytics-trend-surface">
                <svg viewBox="0 0 400 160" preserveAspectRatio="none" role="img" aria-label="Суммы по датам">
                    <g stroke="#e5e5ea">${grid}</g>${lines}<g class="analytics-trend-leaders" opacity=".55"/>
                </svg>
                <div class="analytics-trend-callouts" role="group" aria-label="Категории на графике">${callouts}</div>
            </div>
            <div class="analytics-trend-dates">${dates}</div>
        </div>`;
        this.placeCallouts();
    }

    placeCallouts() {
        const surface = this.plot.querySelector('.analytics-trend-surface');
        const width = surface?.clientWidth;
        if (!width) return;
        const labels = [...surface.querySelectorAll('.analytics-trend-callout')].map(button => ({
            button, width: button.offsetWidth, height: button.offsetHeight
        }));
        const cellWidth = Math.max(...labels.map(label => label.width)) + 8;
        const cellHeight = Math.max(...labels.map(label => label.height)) + 8;
        const columns = Math.max(1, Math.floor(width / cellWidth));
        const height = Math.max(180, Math.ceil(labels.length / columns) * cellHeight);
        surface.style.setProperty('--trend-height', `${height}px`);
        const rows = Math.floor(height / cellHeight);
        const cells = Array.from({ length: rows * columns }, (_, i) => ({
            x: (i % columns + .5) * width / columns,
            y: (Math.floor(i / columns) + .5) * height / rows
        }));
        const leaders = [];
        // Assign one non-overlapping cell per label, favoring a spot just above its peak.
        for (const { button, width: labelWidth, height: labelHeight } of labels) {
            const x = Number(button.dataset.x) * width / 400;
            const y = Number(button.dataset.y) * height / 160;
            let best = 0;
            let bestDistance = Infinity;
            cells.forEach((cell, index) => {
                const coversPeak = Math.abs(cell.x - x) <= labelWidth / 2 + 3 && Math.abs(cell.y - y) <= labelHeight / 2 + 3;
                const distance = Math.hypot(cell.x - x, cell.y - (y - cellHeight / 2)) + (coversPeak ? cellHeight * 2 : 0);
                if (distance < bestDistance) {
                    best = index;
                    bestDistance = distance;
                }
            });
            const [cell] = cells.splice(best, 1);
            button.style.left = `${cell.x}px`;
            button.style.top = `${cell.y}px`;
            const endX = Math.max(cell.x - labelWidth / 2, Math.min(x, cell.x + labelWidth / 2));
            const endY = Math.max(cell.y - labelHeight / 2, Math.min(y, cell.y + labelHeight / 2));
            const color = escapeHTML(button.style.getPropertyValue('--series-color'));
            leaders.push(`<line x1="${button.dataset.x}" y1="${button.dataset.y}" x2="${endX * 400 / width}" y2="${endY * 160 / height}" stroke="${color}"/>`);
        }
        surface.querySelector('.analytics-trend-leaders').innerHTML = leaders.join('');
    }
}
