package app.nkdb.companion

internal fun rawSignature(der:ByteArray):ByteArray {
    require(der.size in 8..72 && der[0].toInt()==48 && der[1].toInt()==der.size-2)
    val out=ByteArray(64)
    var cursor=2
    repeat(2){i->
        require(cursor+2<=der.size && der[cursor++].toInt()==2)
        val length=der[cursor++].toInt()
        require(length in 1..33 && cursor+length<=der.size)
        require(der[cursor]>=0 && (length<33 || der[cursor].toInt()==0))
        val count=minOf(32,length)
        der.copyInto(out,(i+1)*32-count,cursor+length-count,cursor+length)
        cursor+=length
    }
    require(cursor==der.size)
    return out
}
