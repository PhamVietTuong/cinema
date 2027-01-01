import { foldText, matchesSearch } from './search-text';

describe('search-text', () => {
  it('folds case and Vietnamese accents, composed or decomposed', () => {
    expect(foldText('Đà Nẵng')).toBe('da nang');
    expect(foldText('Đà Nẵng'.normalize('NFD'))).toBe('da nang');
  });

  it('matches every word in any order', () => {
    expect(matchesSearch('Cinema Quận 1 - Nguyễn Huệ', 'hue quan')).toBe(true);
    expect(matchesSearch('Cinema Quận 1 - Nguyễn Huệ', 'hue quan 7')).toBe(false);
  });

  it('matches everything on an empty or blank query', () => {
    expect(matchesSearch('x', '')).toBe(true);
    expect(matchesSearch('x', '   ')).toBe(true);
  });
});
