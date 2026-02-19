using { graphs.genai as my }  from '../db/schema';

service MediaService {
    entity File as projection on my.File;
}