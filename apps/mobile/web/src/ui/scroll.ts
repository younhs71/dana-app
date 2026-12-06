import { useLayoutEffect } from 'react'

/** D-033: key(화면·단계)가 바뀌면 맨 위부터 보인다 */
export function useToTop(key: unknown): void {
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [key])
}
