import type { IdeaReference, PredictionSummary, Recommendation, UserProject } from './api';

export type Idea = Recommendation & Partial<Pick<IdeaReference,'status'|'source'|'review_note'|'conditions'|'can_start'>> & { material: string; guideLabel: string };
export type SavedEntry = { record: PredictionSummary; idea?: Idea };

export function isSavedRecommendationDraft(project: UserProject): project is UserProject & { source_prediction_id: number } {
  return !project.recommendation_id && project.source_prediction_id !== null && Boolean(project.reference?.saved_recommendations);
}

export function savedIdeas(records: PredictionSummary[], catalogIdeas: Idea[]): SavedEntry[] {
  return records.filter((record) => Boolean(record.selected_recommendation)).map((record) => {
    const recommendation = record.recommendation_choices?.find((candidate) => candidate.id === record.selected_recommendation)
      || catalogIdeas.find((candidate) => candidate.id === record.selected_recommendation);
    const idea: Idea | undefined = recommendation && { ...recommendation, material: record.title, guideLabel: record.title };
    return { record, idea };
  });
}

export function activeProjectsSorted(projects: UserProject[]): UserProject[] {
  return projects.filter((project) => project.status === 'active' && !isSavedRecommendationDraft(project))
    .slice().sort((a, b) => b.progress_percent - a.progress_percent || b.updated_at.localeCompare(a.updated_at));
}
