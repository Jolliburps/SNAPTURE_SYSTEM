import type {TutorialPhotos} from '../src/api';

export function projectPhotos(stepCount: number): TutorialPhotos {
  return {
    version: 'test',
    source_id: 'test-project',
    source_url: 'https://example.test/project',
    credit: 'Original credit',
    photo_rights: 'Test fixture',
    finished: {url: '/api/tutorial-assets/finished.jpg', source_stage: 'finished', photo_status: 'reference'},
    steps: Array.from({length: stepCount}, (_, step_index) => ({
      url: `/api/tutorial-assets/step-${step_index}.jpg`,
      step_index,
      source_stage: step_index + 1,
      photo_status: 'reference',
    })),
  };
}
