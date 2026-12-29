// 登录的令牌存进钥匙串：只在这台手机上，解锁过一次以后才读得到，不进 iCloud 备份
#import <Foundation/Foundation.h>
#import <Security/Security.h>

static NSMutableDictionary *BadieVaultItem(void) {
    return [@{(__bridge id)kSecClass : (__bridge id)kSecClassGenericPassword,
              (__bridge id)kSecAttrService : @"badie.session",
              (__bridge id)kSecAttrAccount : @"supabase"} mutableCopy];
}

extern "C" {
void BadieVaultWrite(const char *text) {
    NSMutableDictionary *item = BadieVaultItem();
    SecItemDelete((__bridge CFDictionaryRef)item);
    if (!text || !*text) return;
    item[(__bridge id)kSecValueData] = [NSData dataWithBytes:text length:strlen(text)];
    item[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
    SecItemAdd((__bridge CFDictionaryRef)item, NULL);
}

// Unity 收到以后会 free，要给 malloc 出来的
char *BadieVaultRead(void) {
    NSMutableDictionary *item = BadieVaultItem();
    item[(__bridge id)kSecReturnData] = @YES;
    item[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
    CFTypeRef found = NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)item, &found) != errSecSuccess) return strdup("");
    NSData *data = CFBridgingRelease(found);
    NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] ?: @"";
    return strdup(text.UTF8String);
}
}
