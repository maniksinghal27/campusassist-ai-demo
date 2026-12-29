#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npx --yes esbuild@0.25.12 aws/handler.js --bundle --platform=node --format=cjs --target=node24 --external:@aws-sdk/client-dynamodb --outfile="$tmp/index.js"
node --input-type=module - "$tmp" <<'JS'
import fs from 'node:fs';
const dir=process.argv[2];
const code=fs.readFileSync(dir+'/index.js','utf8').replaceAll('\n','\n          ');
const template=fs.readFileSync('aws/stack.yaml','utf8').replace('__BUNDLE__',()=>code);
fs.writeFileSync(dir+'/stack.yaml',template);
JS
origins=$(awk '/Origins:/{found=1} found && /Default:/ {print $2; exit}' aws/stack.yaml)
aws cloudformation deploy --parameter-overrides "Origins=$origins" --region ap-south-1 --stack-name campusassist-judge-demo --template-file "$tmp/stack.yaml" --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset
aws cloudformation describe-stacks --region ap-south-1 --stack-name campusassist-judge-demo --query 'Stacks[0].Outputs[0].OutputValue' --output text
