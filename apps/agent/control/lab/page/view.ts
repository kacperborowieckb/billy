export interface LabView {
  readonly id: string;
  readonly title: string;
  readonly open: (path: readonly string[]) => Promise<HTMLElement>;
}
