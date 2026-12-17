import { withMirror } from '@/view-models/use-mirrored-cameras';

describe('withMirror', () => {
  it('turns a camera on, and off again, leaving the others as they were', () => {
    const on = withMirror(['c920'], 'camera-1', true);
    expect(on).toEqual(['c920', 'camera-1']);
    expect(withMirror(on, 'camera-1', false)).toEqual(['c920']);
    expect(withMirror(on, 'camera-1', true)).toEqual(['c920', 'camera-1']);
  });

  it('follows a camera to its new name', () => {
    expect(withMirror(['gate', 'c920'], 'front-gate', true, 'gate')).toEqual(['c920', 'front-gate']);
    expect(withMirror(['gate'], 'front-gate', false, 'gate')).toEqual([]);
  });
});
