import { useState } from 'react';
import type { Briefing, BriefingQuestion } from '../types';

export interface BriefingSection {
  name: string;
  questions: BriefingQuestion[];
}

/** Groups questions by section, keeping question order and first-seen section order. */
export function groupBySection(
  questions: BriefingQuestion[],
  generalLabel: string,
): BriefingSection[] {
  const sections: BriefingSection[] = [];
  for (const q of questions) {
    const name = q.section ?? generalLabel;
    const existing = sections.find((s) => s.name === name);
    if (existing) existing.questions.push(q);
    else sections.push({ name, questions: [q] });
  }
  return sections;
}

export interface BriefingGroups {
  briefingIndex: number;
  /** Also resets the section to 0. */
  setBriefingIndex: (i: number) => void;
  sectionIndex: number;
  setSectionIndex: (i: number) => void;
  activeBriefing: Briefing | undefined;
  sections: BriefingSection[];
  hasBriefingTabs: boolean;
  hasSectionTabs: boolean;
  visibleQuestions: BriefingQuestion[];
}

/**
 * Briefing and section tab state of the Briefing page. The indices are kept as chosen and clamped
 * only when reading, so a refetch that shortens a list shows its last entry.
 */
export function useBriefingGroups(briefings: Briefing[], generalLabel: string): BriefingGroups {
  const [briefingIndex, setBriefingTab] = useState(0);
  const [sectionIndex, setSectionIndex] = useState(0);

  const hasBriefingTabs = briefings.length > 1;
  const activeBriefing: Briefing | undefined =
    briefings[Math.min(briefingIndex, briefings.length - 1)];
  const questions = activeBriefing?.questions ?? [];
  const sections = groupBySection(questions, generalLabel);
  const hasSectionTabs = sections.length > 1;
  const visibleQuestions = hasSectionTabs
    ? (sections[Math.min(sectionIndex, sections.length - 1)]?.questions ?? [])
    : questions;

  function setBriefingIndex(i: number) {
    setBriefingTab(i);
    setSectionIndex(0);
  }

  return {
    briefingIndex,
    setBriefingIndex,
    sectionIndex,
    setSectionIndex,
    activeBriefing,
    sections,
    hasBriefingTabs,
    hasSectionTabs,
    visibleQuestions,
  };
}
