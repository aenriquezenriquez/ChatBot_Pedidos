/**
 * Util para chequear que la el JSON en string es parseable
 * @param str 
 * @returns true/false
 */
export function isJsonString(str:string) {
    try {
        JSON.parse(str);
    } catch (e) {
        return false;
    }
    return true;
}