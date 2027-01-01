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

class BudgetTrend {
    constructor(view, onSelect, onRefresh) {
        this.view = view;
        this.total = view.querySelector('#analytics-trend-total');
        this.plot = view.querySelector('#analytics-trend-plot');
        this.styleButton = view.querySelector('#analytics-trend-style');
        this.stacked = false;
        this.bucket = null;
        this.plainAxisFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
        this.compactAxisFormat = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 2 });
        new ResizeObserver(() => this.placeCallouts()).observe(this.plot);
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
            const column = event.target.closest('.analytics-trend-bucket');
            if (column) {
                const index = Number(column.dataset.bucket);
                this.bucket = this.bucket === index ? null : index;
                onRefresh();
                if (event.detail === 0) this.plot.querySelector(`[data-bucket="${index}"]`)?.focus({ preventScroll: true });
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
        const geometry = { xAt, yAt, slot, selectedId, count: buckets.count };
        const anchors = new Map();
        const drawnSeries = this.stacked ? this.stackBars(categories, amounts, peaks, anchors, geometry)
            : this.plotLines(categories, amounts, peaks, geometry);
        const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
        const axis = ticks.map(value => `<span data-value="${value / 100}" style="--tick:${yAt(value) / 1.6}%"></span>`).join('');
        const grid = ticks.map(value => `<line x1="0" x2="400" y1="${yAt(value)}" y2="${yAt(value)}"/>`).join('');
        const labelCount = Math.min(4, buckets.count);
        const intervalDetail = index => `${buckets.detailAt(index)} · ${chartRubles(bucketTotals[index])} ₽`;
        const dates = this.bucket !== null ? `<span class="analytics-trend-bucket-detail">${intervalDetail(this.bucket)}</span>` : Array.from({ length: labelCount }, (_, i) => {
            const index = labelCount === 1 ? 0 : Math.round(i * (buckets.count - 1) / (labelCount - 1));
            return `<span style="--tick:${xAt(index) / 4}%">${buckets.labelAt(index)}</span>`;
        }).join('');
        const callouts = categories.map(item => {
            const peak = this.bucket ?? peaks.get(item.id);
            const amount = this.bucket === null ? FinanceData.cents(item.amount) : amounts.get(item.id)[peak];
            if (!amount) return '';
            const share = BudgetChart.chartPercentLabel(amount / (this.bucket === null ? total : bucketTotals[peak]));
            const y = this.stacked ? anchors.get(item.id) : yAt(amounts.get(item.id)[peak]);
            const label = escapeHTML(`${item.name} · ${share} · ${chartRubles(amount)} ₽`);
            return `<button type="button" class="analytics-trend-callout" data-series-id="${escapeHTML(item.id)}" data-x="${xAt(peak)}" data-y="${y}" aria-pressed="${selected(item.id)}" title="${label}" aria-label="${label}" style="--series-color:${escapeHTML(item.color)}">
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
                    ${band}<g stroke="#e5e5ea">${grid}</g>${drawnSeries}<g class="analytics-trend-leaders" opacity=".55"/>
                </svg>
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

    plotLines(categories, amounts, peaks, { xAt, yAt, selectedId, count }) {
        const selected = id => id === selectedId;
        const series = [...categories].sort((a, b) => Number(selected(a.id)) - Number(selected(b.id)));
        return series.map(item => {
            const values = amounts.get(item.id);
            const points = values.map((value, i) => `${xAt(i).toFixed(2)} ${yAt(value).toFixed(2)}`);
            const stroke = escapeHTML(item.color);
            const muted = selectedId !== 'all' && !selected(item.id);
            const dots = values.map((value, i) => value > 0 && (i === peaks.get(item.id) || count <= 12 || selected(item.id))
                ? `<path d="M${points[i]}h.01" stroke-width="5"/>` : '').join('');
            return `<g class="analytics-trend-series${muted ? ' analytics-trend-muted' : ''}" data-series-id="${escapeHTML(item.id)}" stroke="${stroke}" stroke-linecap="round" stroke-linejoin="round" fill="none">
                <path d="M${points.join('L')}" stroke-width="${selected(item.id) ? 2.6 : 1.8}"/>${dots}
            </g>`;
        }).join('');
    }

    stackBars(categories, amounts, peaks, anchors, { xAt, yAt, slot, selectedId, count }) {
        const bottoms = Array(count).fill(0);
        const width = Math.min(54, slot * .68);
        return categories.map(item => {
            const anchor = this.bucket ?? peaks.get(item.id);
            const bars = amounts.get(item.id).map((value, i) => {
                if (!value) return '';
                const bottom = bottoms[i];
                bottoms[i] += value;
                if (i === anchor) anchors.set(item.id, yAt(bottom + value / 2));
                const y = yAt(bottoms[i]);
                return `<rect class="analytics-trend-bar" data-bar="${i}" x="${xAt(i) - width / 2}" y="${y}" width="${width}" height="${yAt(bottom) - y}"/>`;
            }).join('');
            const muted = selectedId !== 'all' && item.id !== selectedId;
            return `<g class="analytics-trend-series${muted ? ' analytics-trend-muted' : ''}" data-series-id="${escapeHTML(item.id)}" fill="${escapeHTML(item.color)}">${bars}</g>`;
        }).join('');
    }

    placeCallouts() {
        const surface = this.plot.querySelector('.analytics-trend-surface');
        const width = surface?.clientWidth;
        if (!width) return;
        const labels = [...surface.querySelectorAll('.analytics-trend-callout')].map(button => ({
            button, width: button.offsetWidth, height: button.offsetHeight
        }));
        if (!labels.length) return;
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
