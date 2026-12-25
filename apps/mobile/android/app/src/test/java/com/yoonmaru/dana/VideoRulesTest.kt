package com.yoonmaru.dana

import com.yoonmaru.dana.media.VideoRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoRulesTest {
    @Test
    fun shrinksShortSideTo720() {
        assertEquals(1280 to 720, VideoRules.fit(1920, 1080))
        assertEquals(720 to 1280, VideoRules.fit(1080, 1920))
        assertEquals(720 to 1280, VideoRules.fit(2160, 3840))
    }

    @Test
    fun keepsSmallVideo() {
        assertNull(VideoRules.fit(1280, 720))
        assertNull(VideoRules.fit(480, 640))
    }

    @Test
    fun sidesAreEven() {
        val (w, h) = VideoRules.fit(1079, 1917)!!
        assertEquals(0, w % 2)
        assertEquals(0, h % 2)
    }

    @Test
    fun rotationSwapsSides() {
        assertEquals(1080 to 1920, VideoRules.shown(1920, 1080, 90))
        assertEquals(1920 to 1080, VideoRules.shown(1920, 1080, 180))
    }

    @Test
    fun neverLongerThanOneMinute() {
        assertEquals(60, VideoRules.seconds(null))
        assertEquals(60, VideoRules.seconds(600))
        assertEquals(30, VideoRules.seconds(30))
        assertEquals(1, VideoRules.seconds(0))
    }
}
