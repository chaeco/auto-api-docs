import { HTTP_METHODS, compareStrings, isHttpMethod, methodRank } from '../http-methods'

describe('http methods', () => {
  it('recognizes canonical methods in any case', () => {
    for (const method of HTTP_METHODS) {
      expect(isHttpMethod(method)).toBe(true)
      expect(isHttpMethod(method.toLowerCase())).toBe(true)
    }
    expect(isHttpMethod('PROPFIND')).toBe(false)
    expect(isHttpMethod('')).toBe(false)
  })

  it('ranks canonical methods by declaration order and unknowns last', () => {
    expect(methodRank('GET')).toBe(0)
    expect(methodRank('trace')).toBe(HTTP_METHODS.length - 1)
    expect(methodRank('PROPFIND')).toBe(HTTP_METHODS.length)
  })

  it('compares by code unit so results do not depend on the runtime locale', () => {
    expect(compareStrings('A', 'a')).toBeLessThan(0)
    expect(compareStrings('a', 'A')).toBeGreaterThan(0)
    expect(compareStrings('same', 'same')).toBe(0)
    // 'B' (66) sorts before 'a' (97) regardless of the default locale.
    expect(['a', 'B'].sort(compareStrings)).toEqual(['B', 'a'])
  })
})
