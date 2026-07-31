import { convertPath, extractPathParams } from '../parse-path.js'

describe('parse-path', () => {
  describe('convertPath', () => {
    it('converts :param to {param}', () => {
      expect(convertPath('/api/users/:id')).toBe('/api/users/{id}')
    })

    it('converts multiple params', () => {
      expect(convertPath('/api/users/:userId/posts/:postId')).toBe('/api/users/{userId}/posts/{postId}')
    })

    it('converts param directories', () => {
      expect(convertPath('/api/users/:userId/posts')).toBe('/api/users/{userId}/posts')
    })

    it('leaves static paths unchanged', () => {
      expect(convertPath('/api/users')).toBe('/api/users')
    })

    it('handles root path', () => {
      expect(convertPath('/')).toBe('/')
    })

    it('handles trailing slash', () => {
      expect(convertPath('/api/users/')).toBe('/api/users/')
    })
  })

  describe('extractPathParams', () => {
    it('extracts single param', () => {
      expect(extractPathParams('/api/users/:id')).toEqual(['id'])
    })

    it('extracts multiple params in order', () => {
      expect(extractPathParams('/api/:userId/posts/:postId')).toEqual(['userId', 'postId'])
    })

    it('returns empty array for static path', () => {
      expect(extractPathParams('/api/users')).toEqual([])
    })

    it('returns empty array for root', () => {
      expect(extractPathParams('/')).toEqual([])
    })
  })
})
