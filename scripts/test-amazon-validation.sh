#!/bin/bash

# Amazon Rainforest API Validation Script
# Phase 5 - Automated Testing

echo "=============================================="
echo "  Amazon Rainforest API Validation - Phase 5"
echo "=============================================="
echo ""

BASE_URL="http://localhost:3001"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test counter
TESTS_PASSED=0
TESTS_FAILED=0

# Helper function to print test results
print_test_result() {
    local test_name=$1
    local status=$2
    
    if [ "$status" = "PASS" ]; then
        echo -e "${GREEN}✓ PASS${NC} - $test_name"
        ((TESTS_PASSED++))
    else
        echo -e "${RED}✗ FAIL${NC} - $test_name"
        ((TESTS_FAILED++))
    fi
}

echo "Starting validation tests..."
echo ""

# Test 1: Health Check
echo "Test 1: Health Check"
echo "-------------------"
HEALTH_RESPONSE=$(curl -s $BASE_URL/api/health)
AMAZON_STATUS=$(echo $HEALTH_RESPONSE | jq -r '.services.amazon // "error"')
EBAY_STATUS=$(echo $HEALTH_RESPONSE | jq -r '.services.ebay // "error"')

if [ "$AMAZON_STATUS" = "enabled" ] && [ "$EBAY_STATUS" = "disabled" ]; then
    print_test_result "Health Check" "PASS"
    echo "  Amazon: $AMAZON_STATUS"
    echo "  eBay: $EBAY_STATUS"
else
    print_test_result "Health Check" "FAIL"
    echo "  Expected: Amazon=enabled, eBay=disabled"
    echo "  Got: Amazon=$AMAZON_STATUS, eBay=$EBAY_STATUS"
fi
echo ""

# Test 2: Product Search
echo "Test 2: Product Search"
echo "----------------------"
SEARCH_RESPONSE=$(curl -s -X POST $BASE_URL/api/marketplaces \
  -H "Content-Type: application/json" \
  -d '{
    "maker": "TOYOTA",
    "model": "COROLLA",
    "year": "2019",
    "engine": "2ZR-FE",
    "userQuery": "air filter"
  }')

AMAZON_COUNT=$(echo $SEARCH_RESPONSE | jq '.results.amazon | length')
EBAY_COUNT=$(echo $SEARCH_RESPONSE | jq '.results.ebay | length')
PROVIDERS_QUERIED=$(echo $SEARCH_RESPONSE | jq '.telemetry.providersQueried')

if [ "$AMAZON_COUNT" -gt 0 ] && [ "$EBAY_COUNT" -eq 0 ] && [ "$PROVIDERS_QUERIED" -eq 1 ]; then
    print_test_result "Product Search" "PASS"
    echo "  Amazon products: $AMAZON_COUNT"
    echo "  eBay products: $EBAY_COUNT"
    echo "  Providers queried: $PROVIDERS_QUERIED"
else
    print_test_result "Product Search" "FAIL"
    echo "  Amazon products: $AMAZON_COUNT (expected > 0)"
    echo "  eBay products: $EBAY_COUNT (expected = 0)"
    echo "  Providers queried: $PROVIDERS_QUERIED (expected = 1)"
fi
echo ""

# Test 3: DTO Schema Validation
echo "Test 3: DTO Schema Validation"
echo "-----------------------------"
FIRST_PRODUCT=$(echo $SEARCH_RESPONSE | jq '.results.amazon[0]')
HAS_URL=$(echo $FIRST_PRODUCT | jq 'has("url")')
HAS_TITLE=$(echo $FIRST_PRODUCT | jq 'has("title")')
HAS_TITLE_HEBREW=$(echo $FIRST_PRODUCT | jq 'has("titleHebrew")')
HAS_PRICE=$(echo $FIRST_PRODUCT | jq 'has("price")')
HAS_PRICE_ILS=$(echo $FIRST_PRODUCT | jq 'has("priceILS")')
HAS_SOURCE=$(echo $FIRST_PRODUCT | jq 'has("source")')
SOURCE_VALUE=$(echo $FIRST_PRODUCT | jq -r '.source')

if [ "$HAS_URL" = "true" ] && [ "$HAS_TITLE" = "true" ] && \
   [ "$HAS_TITLE_HEBREW" = "true" ] && [ "$HAS_PRICE" = "true" ] && \
   [ "$HAS_PRICE_ILS" = "true" ] && [ "$SOURCE_VALUE" = "amazon" ]; then
    print_test_result "DTO Schema" "PASS"
    echo "  All required fields present"
    echo "  Source: $SOURCE_VALUE"
else
    print_test_result "DTO Schema" "FAIL"
    echo "  url: $HAS_URL"
    echo "  title: $HAS_TITLE"
    echo "  titleHebrew: $HAS_TITLE_HEBREW"
    echo "  price: $HAS_PRICE"
    echo "  priceILS: $HAS_PRICE_ILS"
    echo "  source: $SOURCE_VALUE (expected: amazon)"
fi
echo ""

# Test 4: Hebrew Translation
echo "Test 4: Hebrew Translation"
echo "-------------------------"
TITLE=$(echo $FIRST_PRODUCT | jq -r '.title')
TITLE_HEBREW=$(echo $FIRST_PRODUCT | jq -r '.titleHebrew')

if [ "$TITLE" != "$TITLE_HEBREW" ] && [ "$TITLE_HEBREW" != "null" ]; then
    print_test_result "Hebrew Translation" "PASS"
    echo "  English: $TITLE"
    echo "  Hebrew: $TITLE_HEBREW"
else
    print_test_result "Hebrew Translation" "FAIL"
    echo "  Translation might be disabled or failed"
    echo "  English: $TITLE"
    echo "  Hebrew: $TITLE_HEBREW"
fi
echo ""

# Test 5: Currency Conversion
echo "Test 5: Currency Conversion"
echo "---------------------------"
PRICE=$(echo $FIRST_PRODUCT | jq -r '.price')
CURRENCY=$(echo $FIRST_PRODUCT | jq -r '.currency')
PRICE_ILS=$(echo $FIRST_PRODUCT | jq -r '.priceILS')

if [ "$CURRENCY" = "USD" ]; then
    # Calculate expected ILS price (USD * 3.4)
    EXPECTED_ILS=$(echo "$PRICE * 3.4" | bc -l | xargs printf "%.2f")
    
    if [ "$PRICE_ILS" != "null" ]; then
        print_test_result "Currency Conversion" "PASS"
        echo "  Price: $PRICE $CURRENCY"
        echo "  Price ILS: $PRICE_ILS"
        echo "  Expected: $EXPECTED_ILS"
    else
        print_test_result "Currency Conversion" "FAIL"
        echo "  priceILS is null"
    fi
elif [ "$CURRENCY" = "ILS" ]; then
    if [ "$PRICE" = "$PRICE_ILS" ]; then
        print_test_result "Currency Conversion" "PASS"
        echo "  Price already in ILS: $PRICE_ILS"
    else
        print_test_result "Currency Conversion" "FAIL"
        echo "  ILS prices should match"
    fi
else
    echo -e "${YELLOW}⚠ SKIP${NC} - Currency Conversion (currency: $CURRENCY)"
    echo "  Only USD and ILS are tested"
fi
echo ""

# Test 6: Telemetry Validation
echo "Test 6: Telemetry Validation"
echo "----------------------------"
PHASE=$(echo $SEARCH_RESPONSE | jq '.results.amazon[0] | select(.telemetry) | .telemetry.phase // empty')
LATENCY=$(echo $SEARCH_RESPONSE | jq '.telemetry.totalLatencyMs')

if [ "$LATENCY" != "null" ] && [ "$LATENCY" -gt 0 ]; then
    print_test_result "Telemetry" "PASS"
    echo "  Total latency: ${LATENCY}ms"
    echo "  Providers succeeded: $(echo $SEARCH_RESPONSE | jq '.telemetry.providersSucceeded')"
else
    print_test_result "Telemetry" "FAIL"
    echo "  Latency missing or invalid"
fi
echo ""

# Test 7: Latency Benchmark (3 runs)
echo "Test 7: Latency Benchmark"
echo "------------------------"
echo "Running 3 test queries..."
TOTAL_TIME=0

for i in {1..3}; do
    START=$(date +%s%3N)
    curl -s -X POST $BASE_URL/api/marketplaces \
      -H "Content-Type: application/json" \
      -d '{"maker":"TOYOTA","model":"COROLLA","year":"2019","engine":"2ZR-FE","userQuery":"air filter"}' \
      > /dev/null
    END=$(date +%s%3N)
    ELAPSED=$((END - START))
    TOTAL_TIME=$((TOTAL_TIME + ELAPSED))
    echo "  Run $i: ${ELAPSED}ms"
done

AVG_TIME=$((TOTAL_TIME / 3))
echo "  Average: ${AVG_TIME}ms"

if [ "$AVG_TIME" -lt 3000 ]; then
    print_test_result "Latency Benchmark" "PASS"
    echo "  Average latency is acceptable (< 3000ms)"
else
    print_test_result "Latency Benchmark" "FAIL"
    echo "  Average latency is too high (>= 3000ms)"
fi
echo ""

# Summary
echo "=============================================="
echo "  Validation Summary"
echo "=============================================="
echo ""
TOTAL_TESTS=$((TESTS_PASSED + TESTS_FAILED))
echo "Tests Run: $TOTAL_TESTS"
echo -e "${GREEN}Tests Passed: $TESTS_PASSED${NC}"
echo -e "${RED}Tests Failed: $TESTS_FAILED${NC}"
echo ""

if [ $TESTS_FAILED -eq 0 ]; then
    echo -e "${GREEN}✓ ALL TESTS PASSED${NC}"
    echo "Amazon Rainforest API integration is validated and ready!"
    exit 0
else
    echo -e "${RED}✗ SOME TESTS FAILED${NC}"
    echo "Please review the failures above and fix issues before proceeding."
    exit 1
fi

