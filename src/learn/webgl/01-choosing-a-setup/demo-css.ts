import type { Frame } from './state';

// CSS: two copies of the photo. The bottom one is grey; the top one is
// masked by a radial gradient that follows the pointer.
export function mountCss(panel: HTMLElement, src: string) {
  panel.innerHTML = `
    <img class="css-gray" src="${src}" alt="">
    <img class="css-color" src="${src}" alt="">`;
  const color = panel.querySelector<HTMLElement>('.css-color')!;

  return (f: Frame) => {
    const w = panel.clientWidth;
    color.style.setProperty('--x', `${f.x * 100}%`);
    color.style.setProperty('--y', `${f.y * 100}%`);
    color.style.setProperty('--r', `${f.radius * w}px`);
    color.style.setProperty('--soft', `${f.softness * w}px`);
  };
}
