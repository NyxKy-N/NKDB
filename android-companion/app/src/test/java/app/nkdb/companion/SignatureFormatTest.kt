package app.nkdb.companion

import java.security.KeyPairGenerator
import java.security.Signature
import org.junit.Test
import org.junit.Assert.assertTrue

class SignatureFormatTest {
    @Test fun interop(){
        val pair=KeyPairGenerator.getInstance("EC").apply {initialize(256)}.generateKeyPair()
        repeat(64){
            val bytes="sync-$it".toByteArray()
            val der=Signature.getInstance("SHA256withECDSA").run {
                initSign(pair.private)
                update(bytes)
                sign()
            }
            val verifier=Signature.getInstance("SHA256withECDSAinP1363Format")
            verifier.initVerify(pair.public)
            verifier.update(bytes)
            assertTrue(verifier.verify(rawSignature(der)))
        }
    }
    @Test(expected=IllegalArgumentException::class)
    fun truncated(){rawSignature(byteArrayOf(48,6,2,1,1,2,2,1))}
}
