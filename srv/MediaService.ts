import cds from '@sap/cds'
import { File } from '#cds-models/MediaService'
import {
    S3Client,
    GetObjectCommand,
    DeleteObjectCommand
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { log } from '@sap/cds';

const LOG = log("Logger");

function _initializeS3Bucket(objectStore: any) {
    return new S3Client({
        region: objectStore.credentials.region,
        credentials: {
            accessKeyId: objectStore.credentials.access_key_id,
            secretAccessKey: objectStore.credentials.secret_access_key
        }
    });
}

async function _getObjectStream(objectStore: any, s3: S3Client, objectKey: string) {
    const command = new GetObjectCommand({
        Bucket: objectStore.credentials.bucket,
        Key: objectKey
    });

    const response = await s3.send(command);
    console.log("S3 ContentLength:", response.ContentLength);
    return response.Body;
}

export class MediaService extends cds.ApplicationService {
    init() {
        const objectstore = cds.env.requires["triple-rdf-object-store"];
        const s3 = _initializeS3Bucket(objectstore);

        this.on(['UPDATE'], File, async (req) => {
            const file = await SELECT.one.from(File).where({
                ID: req.data.ID
            });

            const upload = new Upload({
                client: s3,
                params: {
                    Bucket: objectstore.credentials.bucket,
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
                    const stream = await _getObjectStream(objectstore, s3, id);

                    return { value: stream };
                }

                return next();
            } catch (error) {
                LOG.error(error);
            }
        });

        this.on('DELETE', 'File', async (req, next) => {
            const id = req.data.ID;

            try {
                await s3.send(new DeleteObjectCommand({
                    Bucket: objectstore.credentials.bucket,
                    Key: id
                }));
                LOG.info("Item deleted correctly in S3");
            } catch (err) {
                req.error(500, "Error deleting from S3");
            }

            return next();
        });

        return super.init();
    }
}
