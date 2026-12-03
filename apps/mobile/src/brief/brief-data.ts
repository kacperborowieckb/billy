export interface EventProposal {
  from: string;
  time: string;
}

export interface BriefEvent {
  id: string;
  time: string;
  title: string;
  proposal?: EventProposal;
}

export interface BriefLoop {
  id: string;
  title: string;
  note: string;
}

export const briefEvents: readonly BriefEvent[] = [
  {
    id: "dentist",
    time: "10:30",
    title: "Dentist",
  },
  {
    id: "lunch",
    time: "13:00",
    title: "Lunch with Anna",
    proposal: { from: "Anna", time: "13:30" },
  },
  {
    id: "dinner",
    time: "19:00",
    title: "Sam's birthday dinner",
  },
];

export const briefLoops: readonly BriefLoop[] = [
  {
    id: "present",
    title: "Buy Sam's present",
    note: "Dinner tonight",
  },
  {
    id: "follow-up",
    title: "Book the follow-up",
    note: "Within 2 weeks",
  },
  { id: "mum", title: "Call Mum", note: "Fri, 6:00 pm" },
];
