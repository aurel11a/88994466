// Decorative, self-contained instrument drawings. No external fonts/images;
// the clock is driven exclusively by the stored story time.
export function clockAngles(clock) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(clock || '').trim());
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    return { hour: (hour % 12) * 30 + minute * 0.5, minute: minute * 6 };
}

const diamond = (x, y, size = 2.5) => `<path d="M${x} ${y-size} l${size} ${size} -${size} ${size} -${size} -${size}Z" fill="currentColor" stroke="none"/>`;

export function observatoryClock(clock) {
    const angles = clockAngles(clock);
    const ticks = Array.from({ length: 60 }, (_, i) => {
        const major = i % 5 === 0;
        return `<line x1="60" y1="20" x2="60" y2="${major ? 26 : 22.5}" stroke-width="${major ? 1 : .55}" opacity="${major ? .95 : .55}" transform="rotate(${i * 6} 60 60)"/>`;
    }).join('');
    return `<svg class="mnema-obs-clock" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" stroke-width=".75">
            <circle cx="60" cy="60" r="44"/><circle cx="60" cy="60" r="36" opacity=".36"/>
            <ellipse cx="60" cy="60" rx="57" ry="15" transform="rotate(-36 60 60)"/>
            <ellipse cx="60" cy="60" rx="18" ry="53" transform="rotate(-36 60 60)" opacity=".37"/>
            ${ticks}
            <path d="M60 10 v6 M60 104 v6 M10 60 h6 M104 60 h6" opacity=".6"/>
            ${diamond(14,93)}${diamond(106,27)}${diamond(60,8,2)}${diamond(60,112,2)}
        </g>
        <g fill="currentColor" font-family="Georgia, serif" font-size="8" text-anchor="middle">
            <text x="60" y="34">XII</text><text x="60" y="92">VI</text><text x="29" y="63">IX</text><text x="91" y="63">III</text>
        </g>
        ${angles ? `<g class="mnema-obs-hands" fill="none" stroke="currentColor" stroke-linecap="round">
            <path d="M60 66 V36" stroke-width="1.8" transform="rotate(${angles.hour} 60 60)"/>
            <path d="M60 67 V27" stroke-width="1.1" transform="rotate(${angles.minute} 60 60)"/>
            <circle cx="60" cy="60" r="2.1" fill="currentColor" stroke="none"/>
        </g>` : `<circle cx="60" cy="60" r="2" fill="currentColor" opacity=".45"/>`}
    </svg>`;
}

export function observatoryGauge(value) {
    const percent = Math.max(0, Math.min(100, Number(value) || 0));
    const ticks = Array.from({ length: 13 }, (_, i) =>
        `<line x1="60" y1="8" x2="60" y2="${i % 3 === 0 ? 16 : 12}" opacity="${i % 3 === 0 ? .9 : .5}" transform="rotate(${-90+i*15} 60 60)"/>`).join('');
    return `<svg class="mnema-obs-gauge" viewBox="0 0 120 66" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" stroke-width=".65">
            <path d="M12 60 A48 48 0 0 1 108 60" opacity=".25"/>
            <path d="M12 60 A48 48 0 0 1 108 60" pathLength="100" stroke-dasharray="${percent} 100" stroke-width="1.6"/>
            ${ticks}
        </g>
        <g transform="rotate(${-90+percent*1.8} 60 60)">${diamond(60,12,2.4)}</g>
    </svg>`;
}
