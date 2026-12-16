import NumberFlow from "number-flow";
import "number-flow/group";

const rollMilliseconds = 1100;
const rollEasing = "cubic-bezier(0.32, 0.72, 0, 1)";

const createDigits = (tens: number) => {
  const digits = new NumberFlow();
  digits.format = { minimumIntegerDigits: 2 };
  digits.digits = { 1: { max: tens } };
  digits.transformTiming = { duration: rollMilliseconds, easing: rollEasing };
  return digits;
};

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return { hours, minutes, total: hours * 60 + minutes };
};

export const createClock = (host: HTMLElement) => {
  const hourDigits = createDigits(2);
  const minuteDigits = createDigits(5);
  const group = document.createElement("number-flow-group");
  group.append(hourDigits, ":", minuteDigits);
  host.replaceChildren(group);
  let shown = 0;

  return (time: string) => {
    const { hours, minutes, total } = minutesOf(time);
    for (const digits of [hourDigits, minuteDigits]) {
      digits.trend = Math.sign(total - shown);
    }
    shown = total;
    hourDigits.update(hours);
    minuteDigits.update(minutes);
  };
};
