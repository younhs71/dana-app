package com.yoonmaru.dana.gateway

/**
 * 통로가 보낼 수 있는 경로: dana-api의 /v1/ 아래 상대 경로만.
 * 화면 쪽(gateway.ts isAllowedPath)과 같은 규칙을 한 번 더 확인한다(화면 묶음을 믿지 않아도 되게).
 */
object PathGuard {
    private val SAFE = Regex("""^/v1/[A-Za-z0-9\-._~/%]*(\?[A-Za-z0-9\-._~=&%+,]*)?$""")
    private val METHODS = setOf("GET", "POST", "PUT", "PATCH", "DELETE")

    fun allowedMethod(method: String): Boolean = method in METHODS

    fun allowed(path: String): Boolean {
        if (!SAFE.matches(path)) return false
        val p = path.substringBefore('?')
        if ("//" in p) return false
        return p.split('/').none { it == ".." || it == "." || it.lowercase().startsWith("%2e") }
    }
}
