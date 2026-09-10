export class FooterTextFlow {
    constructor(stage) {
        this.stage = stage;
        this.columns = Array.from(stage.querySelectorAll('.footer-section')).map(column => {
            const exclusion = document.createElement('span');
            exclusion.className = 'footer-character-exclusion';
            exclusion.setAttribute('aria-hidden', 'true');
            column.prepend(exclusion);
            return { column, exclusion };
        });
    }

    layout(obstacle) {
        this.reset();
        const stageBounds = this.stage.getBoundingClientRect();
        const measurements = this.columns.map(({ column, exclusion }) => ({
            exclusion,
            bounds: column.getBoundingClientRect()
        }));
        for (const { bounds, exclusion } of measurements) {
            const left = bounds.left - stageBounds.left;
            const top = bounds.top - stageBounds.top;
            const relativeLeft = obstacle.left - left - 8;
            const relativeRight = obstacle.right - left + 8;
            const fromTop = Math.max(0, obstacle.top - top - 8);
            const toBottom = Math.max(0, obstacle.bottom - top + 8);
            if (relativeRight <= 0 || relativeLeft >= bounds.width || toBottom === 0 || fromTop >= bounds.height) {
                exclusion.style.width = '0px';
                exclusion.style.height = '0px';
                continue;
            }
            const spaceLeft = Math.max(0, relativeLeft);
            const spaceRight = Math.max(0, bounds.width - relativeRight);
            const floatRight = spaceLeft > spaceRight;
            const available = Math.max(spaceLeft, spaceRight);
            const blockedWidth = available < 80 ? bounds.width
                : Math.min(bounds.width, floatRight ? bounds.width - relativeLeft : relativeRight);
            exclusion.style.cssFloat = floatRight ? 'right' : 'left';
            exclusion.style.width = `${Math.ceil(blockedWidth)}px`;
            exclusion.style.height = `${Math.ceil(toBottom)}px`;
            exclusion.style.shapeOutside = `polygon(0 ${fromTop}px, 100% ${fromTop}px, 100% 100%, 0 100%)`;
        }
    }

    reset() {
        this.columns.forEach(({ exclusion }) => {
            exclusion.style.width = '0px';
            exclusion.style.height = '0px';
        });
    }
}