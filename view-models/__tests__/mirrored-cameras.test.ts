import { toggledMirror } from '@/view-models/use-mirrored-cameras';

describe('toggledMirror', () => {
  it('turns a camera on, and off again, leaving the others as they were', () => {
    const on = toggledMirror(['c920'], 'camera-1');
    expect(on).toEqual(['c920', 'camera-1']);
    expect(toggledMirror(on, 'camera-1')).toEqual(['c920']);
    expect(toggledMirror([], 'gate')).toEqual(['gate']);
  });
});
