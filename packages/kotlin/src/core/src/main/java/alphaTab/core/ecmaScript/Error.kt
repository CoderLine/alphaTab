package alphaTab.core.ecmaScript

import kotlin.Throwable

typealias Error = Throwable

public class RangeError(message: String) : Exception(message)
public class TypeError(message: String) : Exception(message)
