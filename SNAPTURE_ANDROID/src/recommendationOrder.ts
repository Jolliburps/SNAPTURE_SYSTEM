import type {IdeaReference, Recommendation} from './api';

export function isPhotoLibraryIdea(idea: Recommendation & Partial<Pick<IdeaReference, 'status'>>) {
  const photos = idea.photos;
  // Older catalogs included the pencil holder that requires sawing and drilling.
  if (!photos?.finished.url || photos.source_id === 'WOOD-001' || idea.status === 'awaiting_review') return false;
  const photographedSteps = new Set(photos.steps.filter(photo => photo.url).map(photo => photo.step_index));
  return idea.steps.length > 0 && idea.steps.every((step, index) => step.trim() && photographedSteps.has(index));
}

/** Display priority only: never adds choices or changes the server's eligibility. */
export function photoFirstRecommendations<T extends Recommendation>(ideas:readonly T[]):T[] {
  const priority=(idea:T)=>{
    if(!idea.steps?.length || !idea.steps.every(step=>typeof step==='string' && step.trim()))return -1;
    const finished=Boolean(idea.photos?.finished.url);
    const process=Boolean(idea.photos?.steps.some(photo=>photo.url && typeof photo.step_index==='number' && Number.isInteger(photo.step_index) && photo.step_index >= 0 && photo.step_index < idea.steps.length));
    return process?2:finished?1:0;
  };
  return ideas.map((idea,index)=>({idea,index,priority:priority(idea)}))
    .sort((a,b)=>b.priority-a.priority || a.index-b.index).map(row=>row.idea);
}
