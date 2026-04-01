const { EC2Client, DescribeInstancesCommand, RunInstancesCommand, DescribeInstanceStatusCommand } = require("@aws-sdk/client-ec2");
const { S3Client, ListBucketsCommand, CreateBucketCommand, HeadBucketCommand } = require("@aws-sdk/client-s3");
const { decrypt } = require("../models/User.js");

function getEC2Client(user, region) {
  return new EC2Client({
    region: region || "us-east-1",
    credentials: {
      accessKeyId: user.getAwsCredentials(),
      secretAccessKey: decrypt(user.awsSecretAccessKey),
    },
  });
}

function getS3Client(user, region) {
  return new S3Client({
    region: region || "us-east-1",
    credentials: {
      accessKeyId: user.getAwsCredentials(),
      secretAccessKey: decrypt(user.awsSecretAccessKey),
    },
  });
}

async function launchEC2(user, params) {
  const ec2 = getEC2Client(user, params.region);
  const command = new RunInstancesCommand({
    ImageId: params.amiId,
    InstanceType: params.instanceType || "t2.micro",
    MinCount: 1,
    MaxCount: 1,
    KeyName: params.keyName || undefined,
    TagSpecifications: [
      {
        ResourceType: "instance",
        Tags: [{ Key: "Name", Value: params.name || "CloudForge-Instance" }],
      },
    ],
  });
  const result = await ec2.send(command);
  return result.Instances[0];
}

async function describeInstance(user, instanceId, region) {
  const ec2 = getEC2Client(user, region);
  const command = new DescribeInstancesCommand({
    InstanceIds: [instanceId],
  });
  const result = await ec2.send(command);
  const instance = result.Reservations?.[0]?.Instances?.[0];
  if (!instance) throw new Error("Instance not found on AWS");
  return instance;
}

async function listEC2Instances(user, region) {
  const ec2 = getEC2Client(user, region);
  const command = new DescribeInstancesCommand({});
  const result = await ec2.send(command);
  const instances = [];
  for (const reservation of result.Reservations || []) {
    for (const inst of reservation.Instances || []) {
      instances.push(inst);
    }
  }
  return instances;
}

async function createS3Bucket(user, params) {
  const s3 = getS3Client(user, params.region);
  const config = { Bucket: params.bucketName };
  if (params.region && params.region !== "us-east-1") {
    config.CreateBucketConfiguration = { LocationConstraint: params.region };
  }
  const command = new CreateBucketCommand(config);
  await s3.send(command);
  return { bucketName: params.bucketName, region: params.region || "us-east-1" };
}

async function checkBucketStatus(user, bucketName, region) {
  const s3 = getS3Client(user, region);
  const command = new HeadBucketCommand({ Bucket: bucketName });
  try {
    await s3.send(command);
    return "active";
  } catch (err) {
    if (err.name === "NotFound") return "not_found";
    if (err.name === "Forbidden") return "no_access";
    throw err;
  }
}

module.exports = {
  launchEC2,
  describeInstance,
  listEC2Instances,
  createS3Bucket,
  checkBucketStatus,
};
