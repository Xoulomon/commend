/** Paper that leans towards the pointer. Only for a mouse, and not for people who asked for less motion. */
export function tilt(element: HTMLElement) {
  if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  const move = ({ clientX, clientY }: PointerEvent) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const x = (clientX - left) / width - 0.5;
    const y = (clientY - top) / height - 0.5;
    element.style.transform = `perspective(700px) rotateX(${-y * 12}deg) rotateY(${x * 14}deg) translateY(-4px)`;
  };
  const leave = () => (element.style.transform = '');
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerleave', leave);
  return () => {
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerleave', leave);
  };
}
