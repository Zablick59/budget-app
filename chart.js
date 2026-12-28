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
            const label = BudgetChart.percentLabel(share);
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
        ctx.fillText(percent, 32, 45, 40);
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
