/**
 * AnalogStopwatch — Renderer for the iOS-style analog stopwatch.
 * Draws the outer seconds dial, the inner minutes sub-dial, and the animated hands.
 */
export class AnalogStopwatch {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        // Ticks and numbers never change, so they're drawn once and copied into each frame
        this.face = document.createElement('canvas');

        // The dial is drawn in a fixed 300px space; the bitmap follows the canvas's CSS width
        // (set in stopwatch-analog.css) so small windows get a smaller, still crisp dial
        this.cssSize = 300;
        this.lastElapsedMs = 0;
        this.lastLapElapsedMs = null;

        // Center and radius
        this.cx = this.cssSize / 2;
        this.cy = this.cssSize / 2;
        this.outerRadius = this.cssSize / 2 - 10;

        // Sub-dial
        this.subCx = this.cx;
        this.subCy = this.cy - 62;
        this.subRadius = 35;

        // Colors
        this.handColor = '#ff9f0a';
        this.lapHandColor = '#0a84ff';
        this.tickColor = '#d1d1d6';
        this.numberColor = '#d1d1d6';
        this.subHandColor = '#ffffff';

        this.resize();
        this.resizeObserver = new ResizeObserver(() => {
            if (this.resize()) this.draw(this.lastElapsedMs, this.lastLapElapsedMs);
        });
        this.resizeObserver.observe(canvas);
    }

    // Match the bitmap to the rendered size; returns true when it changed
    resize() {
        const dpr = window.devicePixelRatio || 1;
        const rendered = this.canvas.clientWidth || this.cssSize;
        const pixels = Math.round(rendered * dpr);
        if (pixels === this.canvas.width && pixels === this.canvas.height) return false;
        const faceCtx = this.face.getContext('2d');
        for (const ctx of [this.ctx, faceCtx]) {
            ctx.canvas.width = pixels;
            ctx.canvas.height = pixels;
            // Scaling once here keeps every drawing routine in the 300px space
            ctx.setTransform(pixels / this.cssSize, 0, 0, pixels / this.cssSize, 0, 0);
            ctx.lineCap = 'round';
        }
        this.drawOuterDial(faceCtx);
        this.drawSubDial(faceCtx);
        return true;
    }

    draw(elapsedMs, lapElapsedMs = null) {
        if (!this.ctx) return;
        this.lastElapsedMs = elapsedMs;
        this.lastLapElapsedMs = lapElapsedMs;
        const ctx = this.ctx;
        const size = this.cssSize;

        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(this.face, 0, 0, size, size);

        this.drawMinutesHand(elapsedMs);
        // iOS-style blue lap hand underneath the orange main hand once at least one lap is recorded
        if (lapElapsedMs !== null) {
            this.drawSecondsHand(lapElapsedMs, this.lapHandColor, false);
        }
        this.drawSecondsHand(elapsedMs, this.handColor, true);
    }

    drawOuterDial(ctx) {
        const cx = this.cx;
        const cy = this.cy;
        const r = this.outerRadius;

        // Tick marks
        for (let i = 0; i < 60; i++) {
            const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
            const isMajor = i % 5 === 0;

            const outerLen = r;
            const innerLen = isMajor ? r - 16 : r - 8;
            const lineWidth = isMajor ? 2.5 : 1;

            const x1 = cx + Math.cos(angle) * outerLen;
            const y1 = cy + Math.sin(angle) * outerLen;
            const x2 = cx + Math.cos(angle) * innerLen;
            const y2 = cy + Math.sin(angle) * innerLen;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = this.tickColor;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        }

        // Numbers (5, 10, 15 ... 55, 60)
        ctx.fillStyle = this.numberColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (let i = 0; i < 12; i++) {
            const num = i === 0 ? 60 : i * 5;
            const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const textR = r - 30;
            const x = cx + Math.cos(angle) * textR;
            const y = cy + Math.sin(angle) * textR;

            ctx.font = `bold ${num === 60 ? 22 : 20}px -apple-system, "Segoe UI", sans-serif`;
            ctx.fillText(num.toString(), x, y);
        }
    }

    drawSubDial(ctx) {
        const cx = this.subCx;
        const cy = this.subCy;
        const r = this.subRadius;

        // Outer ring
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Tick marks
        for (let i = 0; i < 30; i++) {
            const angle = (i / 30) * Math.PI * 2 - Math.PI / 2;
            const isMajor = i % 5 === 0;

            const outerLen = r - 1;
            const innerLen = isMajor ? r - 8 : r - 4;
            const lineWidth = isMajor ? 1.5 : 0.5;

            const x1 = cx + Math.cos(angle) * outerLen;
            const y1 = cy + Math.sin(angle) * outerLen;
            const x2 = cx + Math.cos(angle) * innerLen;
            const y2 = cy + Math.sin(angle) * innerLen;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        }

        // Numbers (5, 10, 15, 20, 25, 30)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `bold 9px -apple-system, "Segoe UI", sans-serif`;

        for (let i = 0; i < 6; i++) {
            const num = i === 0 ? 30 : i * 5;
            const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
            const textR = r - 14;
            const x = cx + Math.cos(angle) * textR;
            const y = cy + Math.sin(angle) * textR;
            ctx.fillText(num.toString(), x, y);
        }
    }

    // Hand of the inner dial (30-minute cycle)
    drawMinutesHand(elapsedMs) {
        const ctx = this.ctx;
        const cx = this.subCx;
        const cy = this.subCy;

        const totalMinutes = elapsedMs / 60000;
        const minuteAngle = (totalMinutes % 30) / 30 * Math.PI * 2 - Math.PI / 2;
        const handLen = this.subRadius - 10;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
            cx + Math.cos(minuteAngle) * handLen,
            cy + Math.sin(minuteAngle) * handLen
        );
        ctx.strokeStyle = this.subHandColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Center
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = this.handColor;
        ctx.fill();
    }

    drawSecondsHand(elapsedMs, color = this.handColor, drawCenterCap = true) {
        const ctx = this.ctx;
        const cx = this.cx;
        const cy = this.cy;
        const r = this.outerRadius;

        // Second hand
        const totalSeconds = elapsedMs / 1000;
        const secondAngle = (totalSeconds % 60) / 60 * Math.PI * 2 - Math.PI / 2;
        const handLen = r - 35;
        const tailLen = 25;

        // Tail (opposite direction)
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
            cx + Math.cos(secondAngle + Math.PI) * tailLen,
            cy + Math.sin(secondAngle + Math.PI) * tailLen
        );
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Main hand
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
            cx + Math.cos(secondAngle) * handLen,
            cy + Math.sin(secondAngle) * handLen
        );
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (!drawCenterCap) return;

        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#000';
        ctx.fill();
    }

    destroy() {
        if (this.resizeObserver) this.resizeObserver.disconnect();
        this.resizeObserver = null;
        this.ctx = null;
        this.canvas = null;
        this.face = null;
    }
}
