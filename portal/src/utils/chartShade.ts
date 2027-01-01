/** Bar colours that follow the number: light blue for a low day, strong blue for the highest day (Performance Report, KPI Performance).
 *  Near-empty days (under a quarter of the top day) stay pale and don't stretch the scale. */
export function shadeScale(values: number[], isLight = true): (n: number) => string {
  const top = Math.max(0, ...values);
  const v = values.filter((n) => n >= top / 4 && n > 0);
  const [min, max] = v.length ? [Math.min(...v), top] : [0, 1];
  const lo = isLight ? [171, 205, 234] : [44, 78, 110], hi = isLight ? [3, 74, 140] : [92, 200, 255];
  return (n) => {
    const t = max > min ? Math.min(1, Math.max(0, (n - min) / (max - min))) : 1;
    return `rgb(${lo.map((c, i) => Math.round(c + (hi[i] - c) * t)).join(',')})`;
  };
}
