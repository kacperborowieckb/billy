export interface TurnPreparation {
  readonly situation: readonly string[];
  readonly situationSources?: readonly string[];
  readonly carriedSituation?: readonly string[];
  readonly listsUntrustedPendingApproval?: boolean;
  readonly listsFileTextPendingApproval?: boolean;
  readonly gotUntrustedFileText?: boolean;
  readonly mayHoldPrivateText?: boolean;
  readonly lateText: (text: string) => string;
}

export const unpreparedTurn: TurnPreparation = {
  situation: [],
  lateText: (text) => text,
};
