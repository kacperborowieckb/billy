export const abilityGroups = [
  "Notes",
  "Files",
  "Schedules",
  "Routines",
  "Goals",
  "Watches",
  "Scripts",
  "Pages",
  "Profile",
  "Forget",
  "Undo",
  "Settings",
  "Connected services",
  "Permissions",
  "Web",
  "Background Jobs",
  "Work Logs",
  "Billy app",
  "Proposals",
  "Answers without text",
] as const;

export type AbilityGroup = (typeof abilityGroups)[number];

export interface ToolAbility {
  readonly group: AbilityGroup;
  readonly hint: string;
  readonly core?: true;
}

export type JoinedAbility = Omit<ToolAbility, "hint">;

export const abilityOf = ({
  ability,
}: {
  readonly ability?: ToolAbility | undefined;
}) => (ability === undefined ? {} : { ability });
