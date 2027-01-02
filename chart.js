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

function trendBuckets(start, end, stacked) {
    const day = 86_400_000;
    const first = Date.parse(start);
    const last = Date.parse(end);
    const days = (last - first) / day + 1;
    const bucketLimit = stacked ? 15 : Infinity;
    const formatDate = time => {
        const date = new Date(time);
        return `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    };
    const detail = (from, to) => from === to ? formatDate(from) : `${formatDate(from)}–${formatDate(to)}`;
    if (days <= 140) {
        let step = days <= 31 ? 1 : 7;
        if (stacked && days > bucketLimit) step = days <= 31 ? 2 : 7 * Math.ceil(days / (7 * bucketLimit));
        const count = Math.min(bucketLimit, Math.ceil(days / step));
        const startAt = index => first + index * step * day;
        return {
            count,
            caption: days === 1 ? 'За день' : step === 1 ? 'По дням' : step === 7 ? 'По неделям' : 'По интервалам',
            indexOf: date => Math.min(count - 1, Math.floor((Date.parse(date) - first) / (day * step))),
            labelAt: index => formatDate(startAt(index)),
            detailAt: index => detail(startAt(index), index === count - 1 ? last : startAt(index + 1) - day)
        };
    }
    const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
    const firstMonth = monthIndex(start);
    const months = monthIndex(end) - firstMonth + 1;
    const step = Math.ceil(months / (stacked ? bucketLimit : 24));
    const startAt = index => {
        const month = firstMonth + index * step;
        return Date.UTC(Math.floor(month / 12), month % 12, 1);
    };
    return {
        count: Math.ceil(months / step),
        caption: step === 1 ? 'По месяцам' : `Шаг ${step} мес.`,
        indexOf: date => Math.floor((monthIndex(date) - firstMonth) / step),
        labelAt: index => {
            const month = firstMonth + index * step;
            return `${String(month % 12 + 1).padStart(2, '0')}.${String(Math.floor(month / 12)).slice(-2)}`;
        },
        detailAt: index => detail(Math.max(first, startAt(index)), Math.min(last, startAt(index + 1) - day))
    };
}

function trendInk(geometry, width, height) {
    const cell = 4;
    const columns = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    const stride = columns + 1;
    const mask = document.createElement('canvas');
    mask.width = columns;
    mask.height = rows;
    const ctx = mask.getContext('2d', { willReadFrequently: true });
    const scaleX = width / (400 * cell);
    const scaleY = height / (160 * cell);
    ctx.lineWidth = 1.4;
    for (const { points } of geometry.paths) {
        ctx.beginPath();
        points.forEach(({ x, y, value }, i) => {
            const previous = points[i - 1];
            if (previous && (previous.value || value)) {
                ctx.moveTo(previous.x * scaleX, previous.y * scaleY);
                ctx.lineTo(x * scaleX, y * scaleY);
            }
            if (value) ctx.fillRect(x * scaleX - .5, y * scaleY - .5, 1, 1);
        });
        ctx.stroke();
    }
    for (const bar of geometry.bars) {
        ctx.fillRect(bar.x * scaleX, bar.y * scaleY, bar.width * scaleX, bar.height * scaleY);
    }
    const alpha = ctx.getImageData(0, 0, columns, rows).data;
    const sums = new Float32Array(stride * (rows + 1));
    for (let y = 1; y <= rows; y++) {
        let rowSum = 0;
        for (let x = 1; x <= columns; x++) {
            rowSum += alpha[((y - 1) * columns + x - 1) * 4 + 3] / 255;
            sums[y * stride + x] = rowSum + sums[(y - 1) * stride + x];
        }
    }
    return box => {
        const x1 = Math.floor(box.left / cell);
        const y1 = Math.floor(box.top / cell);
        const x2 = Math.ceil(box.right / cell);
        const y2 = Math.ceil(box.bottom / cell);
        return sums[y2 * stride + x2] - sums[y1 * stride + x2] - sums[y2 * stride + x1] + sums[y1 * stride + x1];
    };
}

function trendLinesCross(start, end, otherStart, otherEnd) {
    const side = (a, b, point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    return side(start, end, otherStart) * side(start, end, otherEnd) < 0
        && side(otherStart, otherEnd, start) * side(otherStart, otherEnd, end) < 0;
}

function trendLineCrossesBox(start, end, box) {
    if (Math.max(start.x, end.x) < box.left || Math.min(start.x, end.x) > box.right
        || Math.max(start.y, end.y) < box.top || Math.min(start.y, end.y) > box.bottom) return false;
    if ([start, end].some(({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom)) return true;
    const corners = [{ x: box.left, y: box.top }, { x: box.right, y: box.top },
        { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }];
    return corners.some((point, i) => trendLinesCross(start, end, point, corners[(i + 1) % 4]));
}

class BudgetTrend {
    constructor(view, onSelect, onRefresh) {
        this.view = view;
        this.total = view.querySelector('#analytics-trend-total');
        this.plot = view.querySelector('#analytics-trend-plot');
        this.styleButton = view.querySelector('#analytics-trend-style');
        this.stacked = false;
        this.bucket = null;
        this.iconSegments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
        this.plainAxisFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
        this.compactAxisFormat = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 2 });
        let plotWidth = 0;
        new ResizeObserver(([entry]) => {
            if (entry.contentRect.width === plotWidth) return;
            plotWidth = entry.contentRect.width;
            if (plotWidth) requestAnimationFrame(() => this.placeCallouts());
        }).observe(this.plot);
        document.fonts?.ready.then(() => {
            this.fitAxis();
            this.placeCallouts();
        });
        this.styleButton.addEventListener('click', () => {
            this.stacked = !this.stacked;
            this.bucket = null;
            this.styleButton.setAttribute('aria-pressed', String(this.stacked));
            onRefresh();
        });
        this.plot.addEventListener('click', event => {
            const column = event.target.closest('[data-bucket]');
            if (column) {
                const index = Number(column.dataset.bucket);
                this.bucket = this.bucket === index ? null : index;
                onRefresh();
                if (event.detail === 0) this.plot.querySelector(`.analytics-trend-bucket[data-bucket="${index}"]`)?.focus({ preventScroll: true });
                return;
            }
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

    update(categories, total, selectedId, { start, end, type, transactions, expanded, groupId }) {
        const scope = `${type}:${start}:${end}:${expanded}`;
        if (scope !== this.scope) this.bucket = null;
        this.scope = scope;
        const buckets = trendBuckets(start, end, this.stacked);
        this.total.textContent = `${chartRubles(total)} ₽`;
        this.total.disabled = !expanded;
        if (expanded) this.total.setAttribute('aria-label', `Вернуться к общему графику, ${this.total.textContent}`);
        else this.total.removeAttribute('aria-label');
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
        const bucketTotals = Array(buckets.count).fill(0);
        if (this.stacked) {
            for (const values of amounts.values()) values.forEach((value, i) => { bucketTotals[i] += value; });
        }
        const maximum = this.stacked ? Math.max(...bucketTotals) : Math.max(...[...peaks].map(([id, index]) => amounts.get(id)[index]));
        const top = maximum * 1.05;
        const stepBase = Math.max(1, top / 6);
        const magnitude = 10 ** Math.floor(Math.log10(stepBase));
        const step = [1, 2, 2.5, 5, 10].find(size => size * magnitude >= stepBase) * magnitude;

        const selected = id => id === selectedId;
        const slot = 400 / buckets.count;
        const xAt = this.stacked ? index => (index + .5) * slot : index => buckets.count === 1 ? 200 : 6 + index * 388 / (buckets.count - 1);
        const yAt = value => 152 - value * 144 / top;
        const geometry = { xAt, yAt, slot, selectedId, count: buckets.count, paths: [], bars: [] };
        this.geometry = geometry;
        const anchors = new Map();
        const drawnSeries = this.stacked ? this.stackBars(categories, amounts, peaks, anchors, geometry)
            : this.plotLines(categories, amounts, peaks, geometry);
        const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
        const axis = ticks.map(value => `<span data-value="${value / 100}" style="--tick:${yAt(value) / 1.6}%"></span>`).join('');
        const grid = ticks.map(value => `<line x1="0" x2="400" y1="${yAt(value)}" y2="${yAt(value)}"/>`).join('');
        const labelCount = Math.min(4, buckets.count);
        const intervalDetail = index => `${buckets.detailAt(index)} · ${chartRubles(bucketTotals[index])} ₽`;
        const dates = this.bucket !== null ? `<button type="button" class="analytics-trend-bucket-detail" data-bucket="${this.bucket}" aria-label="${intervalDetail(this.bucket)}. Снять выделение">${intervalDetail(this.bucket)}</button>` : Array.from({ length: labelCount }, (_, i) => {
            const index = labelCount === 1 ? 0 : Math.round(i * (buckets.count - 1) / (labelCount - 1));
            return `<span style="--tick:${xAt(index) / 4}%">${buckets.labelAt(index)}</span>`;
        }).join('');
        const callouts = categories.map(item => {
            const peak = this.bucket ?? peaks.get(item.id);
            const amount = this.bucket === null ? FinanceData.cents(item.amount) : amounts.get(item.id)[peak];
            if (!amount) return '';
            const muted = selectedId !== 'all' && !selected(item.id);
            const share = BudgetChart.chartPercentLabel(amount / (this.bucket === null ? total : bucketTotals[peak]));
            const y = this.stacked ? anchors.get(item.id) : yAt(amounts.get(item.id)[peak]);
            const label = escapeHTML(`${item.name} · ${share} · ${chartRubles(amount)} ₽`);
            return `<button type="button" class="analytics-trend-callout" data-series-id="${escapeHTML(item.id)}" data-x="${xAt(peak)}" data-y="${y}" aria-pressed="${selected(item.id)}"${muted ? ' aria-hidden="true" disabled' : ''} title="${label}" aria-label="${label}" style="--series-color:${escapeHTML(item.color)}">
                <span class="analytics-trend-callout-icon" aria-hidden="true">${escapeHTML(item.icon)}</span>
                <span class="analytics-trend-percent">${escapeHTML(share)}</span>
            </button>`;
        }).join('');
        const bucketButtons = this.stacked ? `<div class="analytics-trend-buckets" role="group" aria-label="Интервалы на графике">${bucketTotals.map((_, i) =>
            `<button type="button" class="analytics-trend-bucket" data-bucket="${i}" aria-label="${intervalDetail(i)}" aria-pressed="${this.bucket === i}"></button>`
        ).join('')}</div>` : '';
        const band = this.bucket === null ? '' : `<rect x="${this.bucket * slot}" y="8" width="${slot}" height="144" rx="4" fill="#e6f4ea"/>`;
        this.plot.innerHTML = `<div class="analytics-trend-grid${this.stacked ? ' analytics-trend-stacked' : ''}">
            <div class="analytics-trend-axis">${axis}</div>
            <div class="analytics-trend-surface">
                <svg viewBox="0 0 400 160" preserveAspectRatio="none" role="img" aria-label="Суммы в рублях. ${buckets.caption}">
                    ${band}<g stroke="#e5e5ea">${grid}</g>${drawnSeries}<g class="analytics-trend-leaders"/>
                </svg>
                ${this.stacked ? '<div class="analytics-trend-bar-icons" aria-hidden="true"></div>' : ''}
                ${bucketButtons}
                <div class="analytics-trend-callouts" role="group" aria-label="Категории на графике">${callouts}</div>
            </div>
            <div class="analytics-trend-dates">${dates}</div>
        </div>`;
        this.fitAxis();
        this.placeCallouts();
    }

    fitAxis() {
        const axis = this.plot.querySelector('.analytics-trend-axis');
        if (!axis || !this.plot.clientWidth) return;
        const ticks = [...axis.children];
        const apply = format => {
            for (const tick of ticks) tick.textContent = format.format(Number(tick.dataset.value));
        };
        apply(this.plainAxisFormat);
        const plainWidth = axis.getBoundingClientRect().width;
        apply(this.compactAxisFormat);
        if (plainWidth < axis.getBoundingClientRect().width) apply(this.plainAxisFormat);
    }

    plotLines(categories, amounts, peaks, { xAt, yAt, selectedId, count, paths }) {
        const selected = id => id === selectedId;
        const series = [...categories].sort((a, b) => Number(selected(a.id)) - Number(selected(b.id)));
        return series.map(item => {
            const values = amounts.get(item.id);
            const stroke = escapeHTML(item.color);
            const muted = selectedId !== 'all' && !selected(item.id);
            const coordinates = values.map((value, i) => ({ x: xAt(i), y: yAt(value), value }));
            paths.push({ id: item.id, points: coordinates });
            const points = coordinates.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`);
            const trace = points.map((point, i) => {
                if (i > 0 && (values[i - 1] || values[i])) return `L${point}`;
                if (values[i] || values[i + 1]) return `M${point}`;
                return '';
            }).join('');
            const dots = values.map((value, i) => value > 0 && (i === peaks.get(item.id) || count <= 12 || selected(item.id))
                ? `<path d="M${points[i]}h.01" stroke-width="5"/>` : '').join('');
            return `<g class="analytics-trend-series${muted ? ' analytics-trend-muted' : ''}" data-series-id="${escapeHTML(item.id)}" stroke="${stroke}" stroke-linecap="round" stroke-linejoin="round" fill="none">
                <path d="${trace}" stroke-width="${selected(item.id) ? 2.6 : 1.8}"/>${dots}
            </g>`;
        }).join('');
    }

    stackBars(categories, amounts, peaks, anchors, { xAt, yAt, slot, selectedId, count, bars: rectangles }) {
        const bottoms = Array(count).fill(0);
        const width = Math.min(54, slot * .68);
        return categories.map(item => {
            const anchor = this.bucket ?? peaks.get(item.id);
            const muted = selectedId !== 'all' && item.id !== selectedId;
            const bars = amounts.get(item.id).map((value, i) => {
                if (!value) return '';
                const bottom = bottoms[i];
                bottoms[i] += value;
                if (i === anchor) anchors.set(item.id, yAt(bottom + value / 2));
                const y = yAt(bottoms[i]);
                const x = xAt(i) - width / 2;
                const height = yAt(bottom) - y;
                rectangles.push({ id: item.id, bucket: i, icon: item.icon, x, y, width, height, value, muted });
                return `<rect class="analytics-trend-bar" data-bar="${i}" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
            }).join('');
            return `<g class="analytics-trend-series${muted ? ' analytics-trend-muted' : ''}" data-series-id="${escapeHTML(item.id)}" fill="${escapeHTML(item.color)}">${bars}</g>`;
        }).join('');
    }

    placeCallouts() {
        const surface = this.plot.querySelector('.analytics-trend-surface');
        const width = surface?.clientWidth;
        if (!width) return;
        const { paths, bars, slot } = this.geometry;
        const candidates = new Map(paths.map(path => [path.id, path.points.filter(point => point.value > 0)]));
        for (const bar of bars) {
            if (this.bucket !== null && bar.bucket !== this.bucket) continue;
            if (!candidates.has(bar.id)) candidates.set(bar.id, []);
            candidates.get(bar.id).push({ x: bar.x + bar.width / 2, y: bar.y + bar.height / 2, value: bar.value });
        }
        const labels = [...surface.querySelectorAll('.analytics-trend-callout')].map(button => ({
            button, width: button.offsetWidth, height: button.offsetHeight,
            points: candidates.get(button.dataset.seriesId).sort((a, b) => b.value - a.value).slice(0, 8)
        })).sort((a, b) => a.points[0].y - b.points[0].y);
        const gap = 4;
        const labelWidth = Math.max(0, ...labels.map(label => label.width));
        const labelHeight = Math.max(0, ...labels.map(label => label.height));
        const rowHeight = labelHeight + 10;
        let zones = [[gap, width - gap]];
        if (this.bucket !== null) {
            const center = this.geometry.xAt(this.bucket) * width / 400;
            const half = Math.min(54, slot * .68) * width / 800 + 5;
            const sides = [[gap, center - half], [center + half, width - gap]];
            if (sides.some(([left, right]) => right - left >= labelWidth)) zones = sides;
        }
        const columns = zones.reduce((count, [left, right]) => count + Math.max(0, Math.floor((right - left + gap) / (labelWidth + gap))), 0);
        const aligned = this.alignCloseAnchors(labels, width, labelWidth, labelHeight + gap);
        let height = aligned?.height ?? Math.max(180, 100 + labels.length * 8, Math.ceil(labels.length / Math.max(1, columns)) * rowHeight);
        let layout = aligned?.layout ?? this.findCalloutPositions(labels, zones, width, height);
        // A little more vertical space gives dense views room without forcing labels onto the lines.
        while (!layout && zones.some(([left, right]) => right - left >= labelWidth)) {
            height += rowHeight * 2;
            layout = this.findCalloutPositions(labels, zones, width, height);
        }
        surface.style.setProperty('--trend-height', `${height}px`);
        surface.querySelector('.analytics-trend-leaders').innerHTML = (layout ?? []).map(({ label, box, point, end }) => {
            const { button } = label;
            const { x, y } = point;
            button.style.left = `${(box.left + box.right) / 2}px`;
            button.style.top = `${(box.top + box.bottom) / 2}px`;
            if (button.disabled) return '';
            const color = escapeHTML(button.style.getPropertyValue('--series-color'));
            const id = escapeHTML(button.dataset.seriesId);
            const x1 = x * 400 / width;
            const y1 = y * 160 / height;
            const dot = this.stacked ? '' : `<path d="M${x1} ${y1}h.01" stroke="${color}" stroke-linecap="round" stroke-width="5"/>`;
            return `<line data-series-id="${id}" x1="${x1}" y1="${y1}" x2="${end.x * 400 / width}" y2="${end.y * 160 / height}" stroke="${color}" stroke-width="1.2" opacity=".85"/>${dot}`;
        }).join('');
        if (this.stacked) {
            surface.querySelector('.analytics-trend-bar-icons').innerHTML = bars.map(bar => {
                if (bar.muted) return '';
                const size = Math.min(11, Math.floor(bar.width * width / 400 - 2), Math.floor(bar.height * height / 160 - 3));
                if (size < 8) return '';
                const icon = this.iconSegments?.segment(bar.icon).containing(0)?.segment ?? [...bar.icon][0];
                if (!icon) return '';
                const x = (bar.x + bar.width / 2) / 4;
                const y = (bar.y + bar.height / 2) / 1.6;
                return `<span style="left:${x}%;top:${y}%;font-size:${size}px">${escapeHTML(icon)}</span>`;
            }).join('');
        }
    }

    alignCloseAnchors(labels, width, labelWidth, rowHeight) {
        if (this.stacked || labels.length < 5) return null;
        const xValues = labels.map(label => label.points[0].x * width / 400);
        const leftEdge = Math.min(...xValues) - 8;
        const rightEdge = Math.max(...xValues) + 8;
        if (rightEdge - leftEdge > 16 + width * .08) return null;
        const leftRoom = leftEdge - 4 >= labelWidth;
        const rightRoom = width - 4 - rightEdge >= labelWidth;
        if (!leftRoom && !rightRoom) return null;
        // Peaks on nearly the same date read more clearly in ordered lanes beside the points.
        const lanes = [];
        if (leftRoom) lanes.push({ edge: leftEdge, side: 'left', labels: [] });
        if (rightRoom) lanes.push({ edge: rightEdge, side: 'right', labels: [] });
        labels.forEach((label, i) => lanes[i % lanes.length].labels.push(label));
        const height = Math.max(180, Math.ceil(labels.length / lanes.length) * rowHeight + 8);
        const layout = lanes.flatMap(lane => {
            let nextTop = 4;
            return lane.labels.map((label, i) => {
                const anchor = label.points[0];
                const point = { x: anchor.x * width / 400, y: anchor.y * height / 160 };
                const lastTop = height - 4 - label.height - (lane.labels.length - i - 1) * rowHeight;
                const top = Math.max(nextTop, Math.min(point.y - label.height / 2, lastTop));
                nextTop = top + rowHeight;
                const left = lane.side === 'left' ? lane.edge - label.width : lane.edge;
                const box = { left, top, right: left + label.width, bottom: top + label.height };
                return { label, box, point, end: { x: lane.edge, y: top + label.height / 2 } };
            });
        });
        return { height, layout };
    }

    findCalloutPositions(labels, zones, width, height) {
        if (!labels.length) return [];
        const ink = trendInk(this.geometry, width, height);
        const placements = [];
        for (const label of labels) {
            const points = label.points.map(point => ({
                x: point.x * width / 400, y: point.y * height / 160,
                penalty: (1 - point.value / label.points[0].value) * 24
            }));
            let best = null;
            let bestScore = Infinity;
            const consider = (left, top) => {
                const box = { left, top, right: left + label.width, bottom: top + label.height };
                if (placements.some(({ box: other }) => box.left < other.right + 4 && box.right > other.left - 4
                    && box.top < other.bottom + 4 && box.bottom > other.top - 4)) return;
                const coverage = ink(box) * 12;
                for (const point of points) {
                    const end = { x: Math.max(box.left, Math.min(point.x, box.right)), y: Math.max(box.top, Math.min(point.y, box.bottom)) };
                    const distance = Math.hypot(point.x - end.x, point.y - end.y);
                    let score = coverage + point.penalty + distance + Math.max(0, 7 - distance) * 9 + (box.top > point.y ? 3 : 0);
                    if (score >= bestScore) continue;
                    for (const placed of placements) {
                        if (trendLineCrossesBox(point, end, placed.box) || trendLineCrossesBox(placed.point, placed.end, box)) score += 60;
                        if (trendLinesCross(point, end, placed.point, placed.end)) score += 24;
                        const sameSide = (box.right <= point.x) === (placed.box.right <= placed.point.x);
                        if (sameSide && Math.abs(placed.point.x - point.x) < 24 && box.top < placed.box.top) score += 20;
                    }
                    if (score < bestScore) {
                        best = { label, box, point, end };
                        bestScore = score;
                    }
                }
            };
            for (const [start, end] of zones) {
                const rightmost = end - label.width;
                if (rightmost < start) continue;
                const bottom = height - label.height - 4;
                for (let y = 4; y <= bottom; y += 6) {
                    for (let x = start; x < rightmost; x += 6) consider(x, y);
                    consider(rightmost, y);
                }
            }
            if (!best) return null;
            placements.push(best);
        }
        return placements;
    }
}
