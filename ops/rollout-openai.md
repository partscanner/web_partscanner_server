<!-- DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md -->
<!-- This document describes OpenAI rollout which is not part of the new architecture. -->

# OpenAI Integration - Rollout Strategy & Operational Playbook

## Overview

This document outlines the phased rollout strategy for OpenAI-powered automotive parts matching, including monitoring, rollback procedures, and operational alerting for production deployment.

The integration consists of two stages:
- **Stage 1**: OEM part number extraction (`resolveOEM`)
- **Stage 2**: Marketplace item compatibility vetting (`vetListings`)

Each stage can be independently controlled through environment variables for safe, incremental deployment.

---

## Rollout Strategy

### Phase 1: Stage 1 Only (OEM Resolution)
**Duration**: 2-4 weeks  
**Goal**: Validate OEM detection quality and transport reliability

```bash
# Configuration
OPENAI_ENABLED=true
OPENAI_VETTING_ENABLED=false  
OPENAI_MODE=live
OPENAI_USE_WEB_SEARCH=true
```

**What's Active**:
- ✅ OEM extraction from `/api/oem/extract` endpoint
- ✅ OpenAI transport layer (timeouts, retries, circuit breaker)
- ✅ VIN-aware processing with privacy protection
- ❌ Marketplace vetting (Stage 2) disabled

**Success Criteria**:
- OEM detection rate ≥ 70% for clear queries
- Average confidence score ≥ 0.65 for detected parts
- P95 latency < 3 seconds for Stage 1
- Circuit breaker stays `closed` ≥ 99.5% of time
- Zero VIN exposure incidents

### Phase 2: Selective Vetting (Single Provider)
**Duration**: 1-2 weeks  
**Goal**: Validate vetting quality on production traffic

```bash
# Configuration  
OPENAI_ENABLED=true
OPENAI_VETTING_ENABLED=true
OPENAI_MODE=live

# Provider-specific rollout (example: Amazon only)
MARKET_AMAZON_ENABLED=true   # Vetting enabled
MARKET_EBAY_ENABLED=true     # Vetting enabled (Stage 2)
MARKET_TEMU_ENABLED=true     # Vetting enabled (Stage 2)
```

**What's Active**:
- ✅ All Stage 1 functionality
- ✅ Stage 2 vetting for Amazon marketplace
- ❌ Vetting for eBay/Temu (fallback to null vetting fields)

**Success Criteria**:
- Match rate 15-40% (varies by search specificity)
- Average confidence ≥ 0.75 for positive matches
- False positive rate < 5% (manual validation sample)
- P95 vetting latency < 5 seconds
- No impact on marketplace search response times

### Phase 3: Full Rollout
**Duration**: Ongoing  
**Goal**: Complete OpenAI integration across all providers

```bash
# Configuration
OPENAI_ENABLED=true
OPENAI_VETTING_ENABLED=true
OPENAI_MODE=live
OPENAI_USE_WEB_SEARCH=true

# All providers active
MARKET_AMAZON_ENABLED=true
MARKET_EBAY_ENABLED=true  
MARKET_TEMU_ENABLED=true
```

**What's Active**:
- ✅ Complete Stage 1 and Stage 2 functionality
- ✅ Multi-provider vetting
- ✅ Full telemetry and monitoring

**Success Criteria**:
- Consistent match rates across providers (±10%)
- User satisfaction metrics improve
- No degradation in search performance
- Stable costs within budget projections

---

## Monitoring & Key Performance Indicators

### Critical Metrics to Watch

#### Stage 1 (OEM Resolution)
| Metric | Healthy Range | Yellow Alert | Red Alert |
|--------|---------------|--------------|-----------|
| Detection Rate | 65-85% | 50-65% | <50% |
| Avg Confidence | 0.60-0.90 | 0.45-0.60 | <0.45 |
| P95 Latency | <3s | 3-5s | >5s |
| Cache Hit Rate | 15-35% | 5-15% | <5% |

#### Stage 2 (Vetting)  
| Metric | Healthy Range | Yellow Alert | Red Alert |
|--------|---------------|--------------|-----------|
| Match Rate | 15-35% | 5-15% or >50% | <5% or >60% |
| Avg Confidence | 0.70-0.90 | 0.55-0.70 | <0.55 |
| P95 Latency | <5s | 5-8s | >8s |
| Precision Rate | >90% | 85-90% | <85% |

#### Transport Layer
| Metric | Healthy Range | Yellow Alert | Red Alert |
|--------|---------------|--------------|-----------|
| CB State | `closed` | `half_open` | `open` |
| 429 Rate | <1/hour | 1-10/hour | >10/hour |
| 5xx Rate | <0.5% | 0.5-2% | >2% |
| Timeout Rate | <1% | 1-3% | >3% |

### Dashboard Requirements
1. **Real-time Overview**: Current CB state, error rates, latency percentiles
2. **Quality Metrics**: OEM detection rates, vetting match rates, confidence distributions
3. **Provider Comparison**: Cross-marketplace performance comparison
4. **Cost Tracking**: Token usage, API call counts, estimated spend
5. **Alerts Panel**: Current alerts, recent incidents, escalation status

---

## Playbook - Rollback & Degradation Procedures

### Scenario 1: High Error Rate (Stage 1 or 2)
**Symptoms**: Detection/match rates drop significantly, confidence scores degraded

#### Immediate Actions (< 5 minutes)
1. **Check Circuit Breaker State**:
   ```bash
   # If CB is open, check OpenAI status
   curl -H "Authorization: Bearer $OPENAI_API_KEY" https://api.openai.com/v1/models
   ```

2. **Force Mock Mode** (isolate external dependency):
   ```bash
   kubectl set env deployment/api-server OPENAI_MODE=mock
   # or
   export OPENAI_MODE=mock && systemctl restart api-server
   ```

3. **Disable Vetting Only** (keep Stage 1 running):
   ```bash
   kubectl set env deployment/api-server OPENAI_VETTING_ENABLED=false
   ```

#### Investigation Actions (< 15 minutes)
1. Check OpenAI API status page and rate limits
2. Review recent prompt/schema changes in deployment logs  
3. Validate API key rotation and permissions
4. Check for unusual traffic patterns or DDoS

#### Recovery Actions
- **If OpenAI Issue**: Wait for service recovery, monitor CB state
- **If Internal Issue**: Rollback recent changes, restore previous config
- **If Rate Limiting**: Increase backoff timing, reduce concurrency

### Scenario 2: Rate Limiting (429 Errors)
**Symptoms**: High `openai_429_rate`, requests being throttled

#### Immediate Actions
1. **Respect Retry-After Headers**:
   ```javascript
   // Already implemented in OpenAIService.js
   const retryAfter = parseInt(error.response?.headers?.['retry-after']) || 60;
   await sleep(retryAfter * 1000);
   ```

2. **Reduce Retry Count**:
   ```bash
   kubectl set env deployment/api-server OPENAI_RETRIES=1  # From default 2
   ```

3. **Increase Backoff Timing**:
   ```bash
   kubectl set env deployment/api-server OPENAI_TIMEOUT_MS=15000  # From 8000
   ```

#### Investigation Actions
1. Check token consumption dashboard for usage spikes
2. Review concurrent request patterns and batching
3. Validate API tier limits and quota consumption
4. Check for retry loops or cascading failures

### Scenario 3: Circuit Breaker Stuck Open
**Symptoms**: `openai_cb_state` remains `open`, no requests getting through

#### Immediate Actions
1. **Check Underlying Issue**:
   ```bash
   # Test OpenAI API directly
   curl -H "Authorization: Bearer $OPENAI_API_KEY" \
        -H "Content-Type: application/json" \
        -d '{"model":"gpt-4","messages":[{"role":"user","content":"test"}],"max_tokens":10}' \
        https://api.openai.com/v1/chat/completions
   ```

2. **Adjust Circuit Breaker Settings**:
   ```bash
   # Increase failure threshold
   kubectl set env deployment/api-server OPENAI_CB_FAILURE_THRESHOLD=10  # From 5
   
   # Reduce cooldown period  
   kubectl set env deployment/api-server OPENAI_CB_COOLDOWN_MS=30000      # From 60000
   ```

3. **Manual Circuit Breaker Reset**:
   ```bash
   # Force restart to reset CB state
   kubectl rollout restart deployment/api-server
   ```

### Scenario 4: Performance Degradation
**Symptoms**: P95 latency exceeds thresholds, user complaints about slow searches

#### Immediate Actions
1. **Check Cache Hit Rates**:
   ```javascript
   // Review cache configuration
   const cacheStats = await cache.getStats();
   console.log('Hit rate:', cacheStats.hitRate);
   ```

2. **Reduce Concurrency**:
   ```bash
   # If using request queuing
   kubectl set env deployment/api-server MAX_CONCURRENT_OPENAI_REQUESTS=5  # From 10
   ```

3. **Enable Selective Caching**:
   ```bash
   # Increase TTL for stable results
   kubectl set env deployment/api-server OPENAI_CACHE_TTL_MS=600000  # 10 minutes
   ```

#### Investigation Actions
1. Profile database query performance for cache misses
2. Check memory usage and potential memory leaks
3. Review OpenAI API response times vs internal processing
4. Validate network latency to OpenAI endpoints

---

## Alerting Configuration

### Critical Alerts (Page On-Call)

#### Stage 1 Failures
```yaml
# OEM Detection Rate Drop
- alert: OEMDetectionRateLow  
  expr: rate(oem_detected[5m]) / rate(oem_attempted[5m]) < 0.5
  for: 5m
  labels:
    severity: critical
  annotations:
    summary: "OEM detection rate below 50% for 5+ minutes"

# Stage 1 Latency High
- alert: OEMLatencyHigh
  expr: histogram_quantile(0.95, oem_latency_ms) > 5000
  for: 3m  
  labels:
    severity: critical
```

#### Transport Layer Issues
```yaml  
# Circuit Breaker Open
- alert: OpenAICircuitBreakerOpen
  expr: openai_cb_state == 2  # open state
  for: 2m
  labels:
    severity: critical
  annotations:
    summary: "OpenAI circuit breaker stuck open"

# High Error Rate  
- alert: OpenAI5xxRateHigh
  expr: rate(openai_5xx_rate[5m]) > 0.02  # 2% error rate
  for: 3m
  labels:
    severity: critical
```

### Warning Alerts (Slack/Email)

#### Quality Degradation
```yaml
# Match Rate Anomaly
- alert: VettingMatchRateAnomaly
  expr: abs(avg_over_time(vet_match_rate[10m]) - avg_over_time(vet_match_rate[1h] offset 1d)) > 0.1
  for: 10m
  labels:
    severity: warning
  annotations:
    summary: "Vetting match rate changed by >10% vs same time yesterday"

# Cost Spike
- alert: OpenAICostSpike  
  expr: increase(openai_tokens_consumed[1h]) > 1.5 * avg_over_time(openai_tokens_consumed[1h] offset 1d)
  for: 15m
  labels:
    severity: warning
```

### Health Check Alerts
```yaml
# Service Health
- alert: OpenAIServiceDown
  expr: up{job="api-server"} == 0
  for: 1m
  labels:
    severity: critical

# Disk Space (for cache/logs)
- alert: DiskSpaceLow
  expr: node_filesystem_free_bytes / node_filesystem_size_bytes < 0.1
  for: 5m
  labels:
    severity: warning
```

---

## Cost Management

### Budget Monitoring
- **Daily Token Budget**: Set limits per environment (dev/staging/prod)
- **Provider Allocation**: Track spend per marketplace integration
- **Feature Usage**: Monitor Stage 1 vs Stage 2 token consumption
- **Efficiency Metrics**: Cost per successful match, cost per OEM detection

### Cost Control Measures
1. **Caching Strategy**: Aggressive caching for repeated queries
2. **Request Batching**: Group multiple items per API call where possible
3. **Model Selection**: Use most cost-effective model that meets quality requirements
4. **Rate Limiting**: Prevent runaway costs from retry loops
5. **Feature Flags**: Quick disable for cost emergencies

### Budget Alert Thresholds
```yaml
- alert: DailyCostExceeded
  expr: daily_openai_cost > daily_budget * 1.2
  labels:
    severity: warning

- alert: MonthlyCostProjection  
  expr: monthly_openai_cost_projection > monthly_budget * 0.9
  labels:
    severity: critical
```

---

## Security Considerations

### API Key Management
- **Rotation Schedule**: Rotate OpenAI API keys monthly
- **Environment Isolation**: Separate keys for dev/staging/prod
- **Access Control**: Limit key access to deployment pipelines only
- **Monitoring**: Alert on unusual usage patterns

### Data Privacy
- **VIN Protection**: Verify no raw VIN exposure in logs or responses
- **PII Redaction**: Ensure user queries and vehicle details are sanitized
- **Request Logging**: Log correlation IDs, not sensitive payloads
- **Compliance**: Regular audits for GDPR/privacy requirements

### Incident Response
1. **Security Alert**: Potential API key compromise or data exposure
2. **Immediate**: Rotate compromised keys, revoke access
3. **Investigation**: Review logs for unauthorized access patterns
4. **Communication**: Notify security team and affected stakeholders
5. **Recovery**: Deploy new keys, verify service restoration

---

## Success Metrics & KPIs

### Business Impact
- **User Experience**: Reduction in "no results" searches
- **Match Quality**: Increase in successful part purchases post-search  
- **Support Load**: Reduction in manual OEM lookup requests
- **Revenue Impact**: Increase in marketplace referral conversions

### Technical Excellence
- **Reliability**: 99.9% uptime for OpenAI integration
- **Performance**: <3s average response time for enhanced searches
- **Quality**: >85% precision for positive compatibility matches
- **Cost Efficiency**: Target cost per successful match

### Operational Maturity
- **Incident Response**: <5 minute detection, <15 minute mitigation
- **Monitoring Coverage**: 100% of critical metrics alerted
- **Rollback Capability**: <1 minute rollback to safe configuration
- **Documentation**: Up-to-date runbooks and escalation procedures

---

## Post-Rollout Operations

### Regular Reviews
- **Weekly**: Performance and cost review with engineering team
- **Monthly**: Quality assessment with product and business stakeholders  
- **Quarterly**: Strategic review of AI model upgrades and feature expansion

### Continuous Improvement
- **A/B Testing**: Ongoing prompt optimization and model comparison
- **Quality Feedback**: Integration with user feedback systems
- **Model Updates**: Evaluation and deployment of new OpenAI models
- **Feature Evolution**: Development of Stage 3 capabilities (recommendations, etc.)

### Documentation Maintenance
- Keep runbooks current with infrastructure changes
- Update alert thresholds based on observed baselines
- Document lessons learned from incidents
- Maintain rollback procedures and test regularly

