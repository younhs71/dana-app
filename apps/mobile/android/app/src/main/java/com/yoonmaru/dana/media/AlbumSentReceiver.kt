package com.yoonmaru.dana.media

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.yoonmaru.dana.sync.AlbumSent

/** 다나 앨범 공유 창에서 받을 곳을 고름. 어디를 골랐는지는 적지 않는다 */
class AlbumSentReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = AlbumSent.put(context)
}
