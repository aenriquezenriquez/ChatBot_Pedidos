import cds from '@sap/cds'
import { File } from '#cds-models/MediaService'
import {
    S3Client,
    GetObjectCommand
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { log } from '@sap/cds';

const LOG = log("Logger");

function _initializeS3Bucket(vcap_services: any) {
    return new S3Client({
        region: vcap_services.objectstore[0].credentials.region,
        credentials: {
            accessKeyId: vcap_services.objectstore[0].credentials.access_key_id,
            secretAccessKey: vcap_services.objectstore[0].credentials.secret_access_key
        }
    });
}

async function _getObjectStream(vcap_services: any, s3: S3Client, objectKey: string) {
    const command = new GetObjectCommand({
        Bucket: vcap_services.objectstore[0].credentials.bucket,
        Key: objectKey
    });

    const response = await s3.send(command);
    console.log("S3 ContentLength:", response.ContentLength);
    return response.Body;
}

function isJsonParseable(json?: string) {
    try {
        if (!json) throw new Error();
        return JSON.parse(json);
    } catch (error) {
        return null;
    }
}

export class MediaService extends cds.ApplicationService {
    init() {
        const vcap_services = isJsonParseable(process.env.VCAP_SERVICES);
        const s3 = _initializeS3Bucket(vcap_services);

        this.on(['UPDATE'], File, async (req) => {
            const file = await SELECT.one.from(File).where({
                ID: req.data.ID
            });

            const upload = new Upload({
                client: s3,
                params: {
                    Bucket: vcap_services?.objectstore[0].credentials.bucket,
                    Key: file?.ID,
                    Body: req.data?.content || undefined,
                    ContentType: file?.mediaType || 'image/jpg'
                }
            });

            await upload.done();
        });

        this.on('READ', 'File', async (req, next) => {
            try {
                 if (req.params?.[0]?.ID && req.query?.SELECT?.columns?.[0]?.ref?.[0] === 'content') {
                    const id = req.data.ID;
                    const stream = await _getObjectStream(vcap_services, s3, id);

                    return { value: stream };
                }

                return next();
            } catch (error) {
                LOG.error(error);
            }
        });

        return super.init();
    }
}
