/** 저장 결과 한 줄 */
export function Said({ msg, error }: { msg: string; error: string }) {
  return (
    <>
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {error && (
        <p className="a-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
