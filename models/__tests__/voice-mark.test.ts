import { titleWithoutVoiceMark } from '../voice-mark';

describe('titleWithoutVoiceMark', () => {
  it.each([
    ['About the roof [Voice note]', 'About the roof'],
    // Six words are kept, and then forty or sixty characters.
    ['What about the old roof [Voice', 'What about the old roof'],
    ['Whatever happened to the roof beams [Voi…', 'Whatever happened to the roof beams'],
    ['Whatever happened to the roof [Voice…', 'Whatever happened to the roof'],
    ['[Voice note]', ''],
    ['[spoken]', ''],
  ])('takes the mark off %s', (title, shown) => {
    expect(titleWithoutVoiceMark(title)).toBe(shown);
  });

  it.each(['About the roof', 'Rename [Voice note] files', 'Notes [draft]', 'Whatever happened to the old roof beam…'])('leaves %s as it is', (title) => {
    expect(titleWithoutVoiceMark(title)).toBe(title);
  });
});
