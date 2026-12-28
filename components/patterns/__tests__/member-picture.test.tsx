/** A person's picture: drawn from the Pond by its version, and changed from the sheet. */
import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { InkProvider } from '@jarida/ink/native';

import i18n from '@/services/i18n';
import { ApiError, api } from '@/services/api-client';
import { pickPortrait } from '@/services/media';

import { MemberFace } from '../member-face';
import { MemberPictureSheet } from '../member-picture-sheet';

const mockAsked = jest.fn();
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/services/haptics', () => ({ tap: jest.fn(async () => {}) }));
jest.mock('@/view-models/use-pond-image', () => ({
  usePondImage: (path: string | null) => {
    mockAsked(path);
    return { uri: path ? 'data:image/jpeg;base64,x' : null, failed: false };
  },
}));
jest.mock('@/services/media', () => ({
  ...jest.requireActual('@/services/media'),
  pickPortrait: jest.fn(),
}));

const { Image } = jest.requireMock('expo-image') as { Image: () => null };

function render(element: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<InkProvider scheme="light">{element}</InkProvider>);
  });
  return tree;
}

const words = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((t) => [t.props.children].flat().join(''));

async function press(tree: ReactTestRenderer, label: string) {
  const target = tree.root.findAll(
    (node) => typeof node.props.onPress === 'function' && node.findAllByType(Text).some((t) => t.props.children === label),
  )[0];
  await act(async () => target.props.onPress());
}

describe('MemberFace', () => {
  it('draws the picture by its version, and the letter without one', () => {
    const drawn = render(
      <MemberFace id="p 1" picture="v1" size={40}>
        <Text>L</Text>
      </MemberFace>,
    );
    expect(mockAsked).toHaveBeenLastCalledWith('/api/v1/profiles/p%201/picture?v=v1');
    expect(drawn.root.findAllByType(Image)).toHaveLength(1);
    expect(words(drawn)).toEqual([]);

    const plain = render(
      <MemberFace id="p1" picture={null} size={40}>
        <Text>L</Text>
      </MemberFace>,
    );
    expect(mockAsked).toHaveBeenLastCalledWith(null);
    expect(words(plain)).toEqual(['L']);
  });
});

describe('MemberPictureSheet', () => {
  const library = i18n.t('people.picture.library');
  const remove = i18n.t('people.picture.remove');
  const onClose = jest.fn();
  const onChanged = jest.fn();
  const sheet = (picture: string | null) =>
    render(<MemberPictureSheet person={{ id: 'p1', name: 'Liz', picture }} onClose={onClose} onChanged={onChanged} />);

  beforeEach(() => {
    jest.restoreAllMocks();
    onClose.mockClear();
    onChanged.mockClear();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('sends the picked picture, shows its version and closes', async () => {
    jest.mocked(pickPortrait).mockResolvedValue('c21hbGw=');
    const send = jest.spyOn(api, 'setProfilePicture').mockResolvedValue({ picture: 'v2' });
    const tree = sheet(null);
    expect(words(tree)).not.toContain(remove);
    await press(tree, library);
    expect(send).toHaveBeenCalledWith('p1', 'c21hbGw=');
    expect(onChanged).toHaveBeenCalledWith('p1', 'v2');
    expect(onClose).toHaveBeenCalled();
  });

  it('stays open and sends nothing when the picker is backed out of', async () => {
    jest.mocked(pickPortrait).mockResolvedValue(null);
    const send = jest.spyOn(api, 'setProfilePicture');
    await press(sheet(null), library);
    expect(send).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says something when the Pond does not answer', async () => {
    jest.mocked(pickPortrait).mockResolvedValue('c21hbGw=');
    jest.spyOn(api, 'setProfilePicture').mockRejectedValue(new TypeError('Network request failed'));
    const tree = sheet(null);
    await press(tree, library);
    expect(words(tree)).toContain(i18n.t('people.picture.failed'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says who may change it when the Pond refuses', async () => {
    jest.spyOn(api, 'removeProfilePicture').mockRejectedValue(new ApiError('no', 403, null));
    const tree = sheet('v1');
    await press(tree, remove);
    expect(words(tree)).toContain(i18n.t('people.picture.notYours'));
    expect(onChanged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
